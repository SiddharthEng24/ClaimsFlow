"""Read-only API over the core tables (list + retrieve only).

Writes do not go through these viewsets: the claim workflow (file / approve /
reject) will call the stored procedures, per CLAUDE.md.
"""
from rest_framework import viewsets

from . import models, serializers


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
    queryset = models.Claim.objects.order_by('claimid')
    serializer_class = serializers.ClaimSerializer


class ClaimDocumentViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = models.Claimdocument.objects.order_by('claimid')
    serializer_class = serializers.ClaimDocumentSerializer
