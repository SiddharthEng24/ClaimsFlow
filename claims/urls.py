from django.urls import path
from rest_framework.authtoken.views import obtain_auth_token
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register('endusers', views.EndUserViewSet, basename='enduser')
router.register('policyholders', views.PolicyHolderViewSet, basename='policyholder')
router.register('adjusters', views.AdjusterViewSet, basename='adjuster')
router.register('policies', views.InsurancePolicyViewSet, basename='insurancepolicy')
router.register('benefits', views.BenefitsViewSet, basename='benefits')
router.register('providers', views.ServiceProviderViewSet, basename='serviceprovider')
router.register('payouts', views.PayoutViewSet, basename='payout')
router.register('claims', views.ClaimViewSet, basename='claim')   # queryset is per-user
router.register('claim-documents', views.ClaimDocumentViewSet, basename='claimdocument')
router.register('bank-accounts', views.BankAccountViewSet, basename='bankaccount')

urlpatterns = [
    # POST {"username": ..., "password": ...} -> {"token": ...}
    path('auth/token/', obtain_auth_token, name='api-token'),
    # GET -> {"claim_id": ..., "payment_id": ...} (next MAX+1; see views.next_ids)
    path('next-ids/', views.next_ids, name='next-ids'),
    # GET -> the logged-in user's role and IDs (see views.me)
    path('me/', views.me, name='me'),
] + router.urls
