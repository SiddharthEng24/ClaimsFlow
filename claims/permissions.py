"""Role-based access, derived from the insurance schema's ISA tables.

A Django user is linked to one EndUser through UserProfile. The role is not
stored anywhere; it is read from the ISA specialization of that EndUser:

    EndUser is a PolicyHolder  ->  role "member"   (scoped to its CertificateID)
    EndUser is an Adjuster     ->  role "adjuster" (its EmployeeID)
    no profile / neither       ->  no role (only role-free endpoints)

The disjointness triggers guarantee an EndUser is never both.
"""
from dataclasses import dataclass

from rest_framework.permissions import BasePermission

from . import models

MEMBER = 'member'
ADJUSTER = 'adjuster'


@dataclass(frozen=True)
class Role:
    name: str | None
    certificate_id: int | None = None   # set for members
    employee_id: int | None = None      # set for adjusters


NO_ROLE = Role(None)


def get_role(request):
    """Resolve (and cache on the request) the caller's role."""
    cached = getattr(request, '_claimsflow_role', None)
    if cached is not None:
        return cached
    role = _resolve(request.user)
    request._claimsflow_role = role
    return role


def _resolve(user):
    if not user or not user.is_authenticated:
        return NO_ROLE
    profile = models.UserProfile.objects.filter(user=user).first()
    if profile is None:
        return NO_ROLE
    ph = models.Policyholder.objects.filter(enduserid_id=profile.enduser_id).first()
    if ph is not None:
        return Role(MEMBER, certificate_id=ph.certificateid)
    adj = models.Adjuster.objects.filter(enduserid_id=profile.enduser_id).first()
    if adj is not None:
        return Role(ADJUSTER, employee_id=adj.employeeid)
    return NO_ROLE


class _HasRole(BasePermission):
    roles = ()
    message = 'Your account does not have the required role for this action.'

    def has_permission(self, request, view):
        return (request.user and request.user.is_authenticated
                and get_role(request).name in self.roles)


class IsMember(_HasRole):
    roles = (MEMBER,)
    message = 'Only members (policyholders) can do this.'


class IsAdjuster(_HasRole):
    roles = (ADJUSTER,)
    message = 'Only adjusters can do this.'


class IsMemberOrAdjuster(_HasRole):
    roles = (MEMBER, ADJUSTER)
