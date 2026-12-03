from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register('endusers', views.EndUserViewSet)
router.register('policyholders', views.PolicyHolderViewSet)
router.register('adjusters', views.AdjusterViewSet)
router.register('policies', views.InsurancePolicyViewSet)
router.register('benefits', views.BenefitsViewSet)
router.register('providers', views.ServiceProviderViewSet)
router.register('payouts', views.PayoutViewSet)
router.register('claims', views.ClaimViewSet)
router.register('claim-documents', views.ClaimDocumentViewSet)

urlpatterns = router.urls
