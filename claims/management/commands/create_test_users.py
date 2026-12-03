"""Create (or reset) the two development logins the frontend uses.

    python manage.py create_test_users

Safe to run repeatedly: existing users get their password reset and their
EndUser link re-pointed. Users live in Django's auth tables, which seed.sql
does not touch, so they survive re-seeding. Rebuilding from schema.sql drops
the whole database, so after a rebuild run: migrate -> seed.sql -> this.

DEVELOPMENT ONLY: the default passwords below are public (they are in git).
Override them with the CLAIMSFLOW_MEMBER_PASSWORD / CLAIMSFLOW_ADJUSTER_PASSWORD
environment variables. The command refuses to run when DEBUG is False.
"""
import os

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from claims import models

# username, EndUserID, expected role, password env var, default password
TEST_USERS = [
    ('siddharth', 1, 'member', 'CLAIMSFLOW_MEMBER_PASSWORD', 'claimsflow-member-dev'),
    ('amrita', 4, 'adjuster', 'CLAIMSFLOW_ADJUSTER_PASSWORD', 'claimsflow-adjuster-dev'),
]


class Command(BaseCommand):
    help = 'Create or reset the development member and adjuster logins (DEBUG only).'

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError('Refusing to create users with known passwords while DEBUG is False.')

        User = get_user_model()
        rows = []
        with transaction.atomic():
            for username, enduser_id, role, env_var, default_pw in TEST_USERS:
                enduser = models.Enduser.objects.filter(pk=enduser_id).first()
                if enduser is None:
                    raise CommandError(f'EndUser {enduser_id} not found. Load seed.sql first.')
                self._check_role(enduser_id, role)

                password = os.environ.get(env_var) or default_pw
                user, created = User.objects.get_or_create(username=username)
                user.email = enduser.email
                first, _, last = enduser.fullname.partition(' ')
                user.first_name, user.last_name = first, last
                user.set_password(password)
                user.save()
                models.UserProfile.objects.update_or_create(user=user, defaults={'enduser_id': enduser_id})
                rows.append((username, role, enduser_id, enduser.fullname,
                             'env ' + env_var if os.environ.get(env_var) else password,
                             'created' if created else 'reset'))

        self.stdout.write(self.style.SUCCESS('Development logins (POST /api/auth/token/):'))
        for username, role, eid, name, pw, what in rows:
            self.stdout.write(f'  {username:10} {role:9} EndUser {eid} ({name})  password: {pw}  [{what}]')

    @staticmethod
    def _check_role(enduser_id, role):
        is_member = models.Policyholder.objects.filter(enduserid_id=enduser_id).exists()
        is_adjuster = models.Adjuster.objects.filter(enduserid_id=enduser_id).exists()
        actual = 'member' if is_member else 'adjuster' if is_adjuster else None
        if actual != role:
            raise CommandError(f'EndUser {enduser_id} should be a {role} but is {actual or "neither"}. '
                               'Load seed.sql first.')
