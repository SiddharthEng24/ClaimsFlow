"""API over the core tables.

Reads (list + retrieve) use the unmanaged models. The only writes are the claim
workflow actions on ClaimViewSet (file / approve / reject), which call the
stored procedures through a raw cursor in claims/procedures.py, never the ORM.

Access (all endpoints require login; roles come from claims/permissions.py):

    policies, benefits, providers       any logged-in user
    claims  list / retrieve             member: own claims; adjuster: assigned claims
    claims  file                        member only, always as themselves
    claims  approve / reject            adjuster only, and only on claims assigned to them
    endusers, policyholders, adjusters  adjuster only
    payouts, claim-documents,
    bank-accounts                       adjuster only, and only rows tied to a
                                        claim assigned to them (see below)
    next-ids                            member or adjuster
    me                                  any logged-in user (own identity only)
"""
from django.db import connection
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from . import models, procedures, serializers
from .permissions import ADJUSTER, MEMBER, IsAdjuster, IsMember, IsMemberOrAdjuster, get_role


# --- Reference data: readable by any logged-in user ------------------------
class InsurancePolicyViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Insurancepolicy.objects.order_by('policyid')
    serializer_class = serializers.InsurancePolicySerializer
    permission_classes = [IsAuthenticated]


class BenefitsViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Benefits.objects.order_by('benefitsid')
    serializer_class = serializers.BenefitsSerializer
    permission_classes = [IsAuthenticated]


class ServiceProviderViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Serviceprovider.objects.order_by('providerid')
    serializer_class = serializers.ServiceProviderSerializer
    permission_classes = [IsAuthenticated]


# --- People and money: adjusters only ---------------------------------------
class EndUserViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Enduser.objects.order_by('enduserid')
    serializer_class = serializers.EndUserSerializer
    permission_classes = [IsAdjuster]


class PolicyHolderViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Policyholder.objects.order_by('certificateid')
    serializer_class = serializers.PolicyHolderSerializer
    permission_classes = [IsAdjuster]


class AdjusterViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Adjuster.objects.order_by('employeeid')
    serializer_class = serializers.AdjusterSerializer
    permission_classes = [IsAdjuster]


def _assigned_claims(request):
    """Claims assigned to the requesting adjuster (Claim.EmployeeID)."""
    return models.Claim.objects.filter(employeeid_id=get_role(request).employee_id)


class PayoutViewSet(viewsets.ReadOnlyModelViewSet):
    """Payouts of claims assigned to the requesting adjuster (via Claim.PaymentID)."""
    serializer_class = serializers.PayoutSerializer
    permission_classes = [IsAdjuster]

    def get_queryset(self):
        paid = _assigned_claims(self.request).filter(paymentid__isnull=False)
        return models.Payout.objects.filter(
            paymentid__in=paid.values('paymentid')).order_by('paymentid')


class ClaimDocumentViewSet(viewsets.ReadOnlyModelViewSet):
    """Documents of claims assigned to the requesting adjuster."""
    serializer_class = serializers.ClaimDocumentSerializer
    permission_classes = [IsAdjuster]

    def get_queryset(self):
        return models.Claimdocument.objects.filter(
            claimid__in=_assigned_claims(self.request).values('claimid')).order_by('claimid')


class BankAccountViewSet(viewsets.ReadOnlyModelViewSet):
    """Bank accounts, for filling `bank_account` when approving a claim.

    Only accounts of policyholders who have a claim assigned to the requesting
    adjuster (an account is tied to a claim through the claim's policyholder).

    GET /api/bank-accounts/                    those accounts
    GET /api/bank-accounts/?policyholder=1003  ...of that policyholder
    GET /api/bank-accounts/?claim=8003         accounts of that claim's policyholder;
                                               404 if the claim isn't assigned to you
    Returns a list: the schema allows a policyholder more than one account.
    """
    serializer_class = serializers.BankAccountSerializer
    permission_classes = [IsAdjuster]

    def get_queryset(self):
        assigned = _assigned_claims(self.request)
        qs = models.Bankaccount.objects.filter(
            certificateid__in=assigned.values('certificateid')).order_by('accountid')
        params = self.request.query_params
        if 'policyholder' in params:
            qs = qs.filter(certificateid_id=_int_param(params, 'policyholder'))
        if 'claim' in params:
            claim_id = _int_param(params, 'claim')
            # Same answer for "no such claim" and "someone else's claim", like
            # GET /api/claims/{id}/: don't reveal claims outside your queue.
            holder = assigned.filter(pk=claim_id).values_list('certificateid_id', flat=True).first()
            if holder is None:
                raise NotFound(f'No claim {claim_id} is assigned to you.')
            qs = qs.filter(certificateid_id=holder)
        return qs


def _int_param(params, name):
    try:
        return int(params[name])
    except ValueError:
        raise ValidationError({name: ['A valid integer is required.']})


# --- Who am I ----------------------------------------------------------------
@api_view(['GET'])
@permission_classes([IsAuthenticated])
def me(request):
    """GET /api/me/ -> the caller's own identity and role.

    role is "member", "adjuster", or null (a login not linked to an EndUser,
    e.g. an admin account). certificateid is set only for members,
    employeeid only for adjusters.
    """
    user = request.user
    role = get_role(request)
    profile = models.UserProfile.objects.filter(user=user).first()
    enduser = (models.Enduser.objects.filter(pk=profile.enduser_id).first()
               if profile else None)
    return Response({
        'username': user.username,
        'role': role.name,
        'enduserid': enduser.enduserid if enduser else None,
        'certificateid': role.certificate_id,
        'employeeid': role.employee_id,
        'fullname': enduser.fullname if enduser else user.get_full_name() or None,
        'email': enduser.email if enduser else user.email or None,
    })


# --- Next available IDs ------------------------------------------------------
# The schema uses explicit INT keys (no AUTO_INCREMENT), so the caller supplies
# claim_id / payment_id. This helper lets the frontend fill them in.
#
# NOT concurrency-safe: two clients can read the same MAX+1 at the same time,
# and the second CALL then fails with a duplicate key (409 duplicate_key);
# the frontend should fetch a fresh ID and retry. Production would use
# AUTO_INCREMENT or a sequence table and let the database assign the key.
SQL_NEXT_IDS = """
    SELECT (SELECT COALESCE(MAX(ClaimID),   8000) + 1 FROM Claim)  AS next_claim_id,
           (SELECT COALESCE(MAX(PaymentID), 7000) + 1 FROM Payout) AS next_payment_id
"""


@api_view(['GET'])
@permission_classes([IsMemberOrAdjuster])
def next_ids(request):
    """GET /api/next-ids/ -> {"claim_id": 8004, "payment_id": 7003}"""
    with connection.cursor() as cursor:
        cursor.execute(SQL_NEXT_IDS)
        claim_id, payment_id = cursor.fetchone()
    return Response({'claim_id': claim_id, 'payment_id': payment_id})


# --- Claims -----------------------------------------------------------------
class ClaimViewSet(viewsets.ReadOnlyModelViewSet):
    """Claims: read endpoints, plus the stored-procedure workflow actions.

    POST /api/claims/file/           -> CALL sp_FileClaim(...)       (member)
    POST /api/claims/{id}/approve/   -> CALL sp_ApproveClaim(...)    (adjuster)
    POST /api/claims/{id}/reject/    -> CALL sp_RejectClaim(id)      (adjuster)
    """
    serializer_class = serializers.ClaimSerializer
    lookup_value_regex = r'\d+'   # ClaimID is an INT; non-numeric ids are a 404

    def get_permissions(self):
        if self.action == 'file':
            return [IsMember()]
        if self.action in ('approve', 'reject'):
            return [IsAdjuster()]
        return [IsMemberOrAdjuster()]

    def get_queryset(self):
        qs = models.Claim.objects.order_by('claimid')
        role = get_role(self.request)
        if role.name == MEMBER:
            # Members only ever see their own claims; anyone else's is a 404.
            # Join the payout so payout_details costs no extra query per row.
            qs = qs.filter(certificateid_id=role.certificate_id).select_related('paymentid')
        elif role.name == ADJUSTER:
            # Adjusters only see the claims assigned to them (Claim.EmployeeID).
            qs = qs.filter(employeeid_id=role.employee_id)
        return qs

    def _not_assigned(self, claim_id):
        """403 response if the claim exists but belongs to another adjuster, else None.

        A missing claim is left to the procedure, which answers 404 claim_not_found.
        Checked before the CALL, outside its transaction: safe because nothing in
        the API reassigns a claim once filed.
        """
        employee_id = (models.Claim.objects.filter(pk=claim_id)
                       .values_list('employeeid_id', flat=True).first())
        if employee_id is None or employee_id == get_role(self.request).employee_id:
            return None
        return Response({'error': 'claim_not_assigned',
                         'message': f'Claim {claim_id} is assigned to another adjuster.'},
                        status=status.HTTP_403_FORBIDDEN)

    def get_serializer_class(self):
        # Lets the browsable API show the right input form for each action.
        return {
            'file': serializers.FileClaimInputSerializer,
            'approve': serializers.ApproveClaimInputSerializer,
        }.get(self.action, serializers.ClaimSerializer)

    def _run(self, fn, *args, claim_id, created=False):
        try:
            fn(*args)
        except procedures.ProcedureError as err:
            return Response(err.as_response_data(), status=err.status)
        claim = models.Claim.objects.get(pk=claim_id)
        serializer = serializers.ClaimSerializer(claim, context=self.get_serializer_context())
        return Response(serializer.data,
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def file(self, request):
        data = dict(self._validated(serializers.FileClaimInputSerializer, request))
        own = get_role(request).certificate_id
        if data.get('policyholder') not in (None, own):
            raise PermissionDenied('Members can only file claims for themselves.')
        data['policyholder'] = own
        try:
            data['adjuster'] = procedures.pick_adjuster()
        except procedures.ProcedureError as err:
            return Response(err.as_response_data(), status=err.status)
        return self._run(procedures.file_claim, data, claim_id=data['claim_id'], created=True)

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        claim_id = int(pk)
        if (refused := self._not_assigned(claim_id)) is not None:
            return refused
        data = self._validated(serializers.ApproveClaimInputSerializer, request)
        return self._run(procedures.approve_claim, claim_id, data, claim_id=claim_id)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        claim_id = int(pk)
        if (refused := self._not_assigned(claim_id)) is not None:
            return refused
        return self._run(procedures.reject_claim, claim_id, claim_id=claim_id)

    @staticmethod
    def _validated(serializer_class, request):
        s = serializer_class(data=request.data)
        s.is_valid(raise_exception=True)   # -> 400 with field errors
        return s.validated_data
