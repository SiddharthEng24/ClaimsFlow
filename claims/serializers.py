"""Read-only serializers for the core Claimsflow tables.

The models keep inspectdb's names (``certificateid``, ``policyid``, ...) so they
stay easy to re-sync with schema.sql. The serializers translate those into
readable JSON names for the frontend:

    model field (FK)   JSON key
    ----------------   ------------
    enduserid          enduser
    certificateid      policyholder
    employeeid         adjuster
    policyid           policy
    providerid         provider
    paymentid          payout
    accountid          bank_account
    claimid            claim

Each FK is read from its raw ``<field>_id`` column, so it serializes as the
referenced primary key without loading the related row (no extra queries).

MySQL BOOLEAN columns (FamilyCoverage, ComplyAgreement) are TINYINT(1), which
inspectdb maps to IntegerField; they are exposed here as true/false.
"""
from rest_framework import serializers

from . import models
from .permissions import MEMBER, get_role


def fk(attname):
    """A read-only FK exposed as the referenced primary key value."""
    return serializers.IntegerField(source=attname, read_only=True)


class EndUserSerializer(serializers.ModelSerializer):
    class Meta:
        model = models.Enduser
        fields = ['enduserid', 'email', 'fullname', 'phonenumber', 'dateofbirth']


class PolicyHolderSerializer(serializers.ModelSerializer):
    enduser = fk('enduserid_id')

    class Meta:
        model = models.Policyholder
        fields = ['certificateid', 'gender', 'enduser']


class AdjusterSerializer(serializers.ModelSerializer):
    enduser = fk('enduserid_id')

    class Meta:
        model = models.Adjuster
        fields = ['employeeid', 'enduser']


class InsurancePolicySerializer(serializers.ModelSerializer):
    policyholder = fk('certificateid_id')
    familycoverage = serializers.BooleanField(read_only=True, allow_null=True)

    class Meta:
        model = models.Insurancepolicy
        fields = ['policyid', 'description', 'effectiveperiod', 'familycoverage', 'policyholder']


class BenefitsSerializer(serializers.ModelSerializer):
    policy = fk('policyid_id')

    class Meta:
        model = models.Benefits
        fields = ['benefitsid', 'benefitcoverage', 'benefittype', 'policy']


class ServiceProviderSerializer(serializers.ModelSerializer):
    complyagreement = serializers.BooleanField(read_only=True, allow_null=True)

    class Meta:
        model = models.Serviceprovider
        fields = ['providerid', 'name', 'complyagreement']


class BankAccountSerializer(serializers.ModelSerializer):
    policyholder = fk('certificateid_id')

    class Meta:
        model = models.Bankaccount
        fields = ['accountid', 'institutionnumber', 'transfernumber', 'policyholder']


class PayoutSerializer(serializers.ModelSerializer):
    bank_account = fk('accountid_id')

    class Meta:
        model = models.Payout
        fields = ['paymentid', 'reimbursedamount', 'percentagereimbursed', 'paymentdate', 'bank_account']


class OwnPayoutSerializer(serializers.ModelSerializer):
    """The parts of a payout a member may see about their own claim.

    Deliberately omits the bank account: the member doesn't need it here.
    """
    class Meta:
        model = models.Payout
        fields = ['reimbursedamount', 'percentagereimbursed', 'paymentdate']
        read_only_fields = fields


class ClaimSerializer(serializers.ModelSerializer):
    payout = fk('paymentid_id')            # null while the claim is Pending
    provider = fk('providerid_id')
    policy = fk('policyid_id')
    adjuster = fk('employeeid_id')
    policyholder = fk('certificateid_id')
    # {reimbursedamount, percentagereimbursed, paymentdate} for the member who
    # owns the claim, once it has a payout; null otherwise (including for
    # adjusters, who use /api/payouts/). Needs the request in the context.
    payout_details = serializers.SerializerMethodField()

    class Meta:
        model = models.Claim
        fields = ['claimid', 'submissiondate', 'servicedate', 'claimstatus', 'submittedtotal',
                  'claimantname', 'payout', 'payout_details', 'provider', 'policy', 'adjuster',
                  'policyholder']

    def get_payout_details(self, claim):
        if claim.paymentid_id is None:
            return None
        request = self.context.get('request')
        if request is None:
            return None
        role = get_role(request)
        # Ownership is checked here even though members' querysets are already
        # limited to their own claims, so a future endpoint can't leak payouts.
        if role.name != MEMBER or claim.certificateid_id != role.certificate_id:
            return None
        return OwnPayoutSerializer(claim.paymentid).data


# ---------------------------------------------------------------------------
# Write-workflow input (validated here for type/format only; business rules,
# FKs and CHECK constraints are enforced by MySQL and surfaced as errors).
# Field names match the read API's readable names.
# ---------------------------------------------------------------------------
class FileClaimInputSerializer(serializers.Serializer):
    claim_id = serializers.IntegerField()           # schema has no AUTO_INCREMENT
    service_date = serializers.DateField()
    submitted_total = serializers.DecimalField(max_digits=12, decimal_places=2)
    claimant_name = serializers.CharField(max_length=100)
    provider = serializers.IntegerField()
    policy = serializers.IntegerField()
    # No `adjuster`: the API assigns the least-loaded adjuster itself
    # (procedures.pick_adjuster). Sending one is rejected, see validate().
    # Optional: the API fills in the logged-in member's own CertificateID and
    # rejects (403) any other value.
    policyholder = serializers.IntegerField(required=False)
    receipt = serializers.CharField(max_length=255, required=False, allow_null=True)

    def validate(self, attrs):
        # DRF would silently drop an unknown field; refuse it instead so no
        # client believes it chose the adjuster.
        if 'adjuster' in self.initial_data:
            raise serializers.ValidationError(
                {'adjuster': ['Adjusters are assigned automatically; do not send one.']})
        return attrs


class ApproveClaimInputSerializer(serializers.Serializer):
    payment_id = serializers.IntegerField()         # new Payout's ID
    reimbursed_amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    percentage_reimbursed = serializers.DecimalField(max_digits=5, decimal_places=2)
    bank_account = serializers.IntegerField()


class ClaimDocumentSerializer(serializers.ModelSerializer):
    # ClaimID is both this table's PK and its FK to Claim.
    claim = fk('claimid_id')

    class Meta:
        model = models.Claimdocument
        fields = ['claim', 'healthcard', 'testresults', 'receipt', 'diagnosisreport', 'prescription']
