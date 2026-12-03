"""API over the core tables.

Reads (list + retrieve) use the unmanaged models. The only writes are the claim
workflow actions on ClaimViewSet (file / approve / reject), which call the
stored procedures through a raw cursor in claims/procedures.py, never the ORM.
"""
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from . import models, procedures, serializers


class EndUserViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Enduser.objects.order_by('enduserid')
    serializer_class = serializers.EndUserSerializer


class PolicyHolderViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Policyholder.objects.order_by('certificateid')
    serializer_class = serializers.PolicyHolderSerializer


class AdjusterViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Adjuster.objects.order_by('employeeid')
    serializer_class = serializers.AdjusterSerializer


class InsurancePolicyViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Insurancepolicy.objects.order_by('policyid')
    serializer_class = serializers.InsurancePolicySerializer


class BenefitsViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Benefits.objects.order_by('benefitsid')
    serializer_class = serializers.BenefitsSerializer


class ServiceProviderViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Serviceprovider.objects.order_by('providerid')
    serializer_class = serializers.ServiceProviderSerializer


class PayoutViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Payout.objects.order_by('paymentid')
    serializer_class = serializers.PayoutSerializer


class ClaimViewSet(viewsets.ReadOnlyModelViewSet):
    """Claims: read endpoints, plus the stored-procedure workflow actions.

    POST /api/claims/file/           -> CALL sp_FileClaim(...)
    POST /api/claims/{id}/approve/   -> CALL sp_ApproveClaim(...)
    POST /api/claims/{id}/reject/    -> CALL sp_RejectClaim(id)
    """
    queryset = models.Claim.objects.order_by('claimid')
    serializer_class = serializers.ClaimSerializer
    lookup_value_regex = r'\d+'   # ClaimID is an INT; non-numeric ids are a 404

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
        return Response(serializers.ClaimSerializer(claim).data,
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=False, methods=['post'])
    def file(self, request):
        data = self._validated(serializers.FileClaimInputSerializer, request)
        return self._run(procedures.file_claim, data, claim_id=data['claim_id'], created=True)

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        claim_id = int(pk)
        data = self._validated(serializers.ApproveClaimInputSerializer, request)
        return self._run(procedures.approve_claim, claim_id, data, claim_id=claim_id)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        claim_id = int(pk)
        return self._run(procedures.reject_claim, claim_id, claim_id=claim_id)

    @staticmethod
    def _validated(serializer_class, request):
        s = serializer_class(data=request.data)
        s.is_valid(raise_exception=True)   # -> 400 with field errors
        return s.validated_data


class ClaimDocumentViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Claimdocument.objects.order_by('claimid')
    serializer_class = serializers.ClaimDocumentSerializer
