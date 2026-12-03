# This is an auto-generated Django model module.
# You'll have to do the following manually to clean this up:
#   * Rearrange models' order
#   * Make sure each model has one field with primary_key=True
#   * Make sure each ForeignKey and OneToOneField has `on_delete` set to the desired behavior
#   * Remove `managed = False` lines if you wish to allow Django to create, modify, and delete the table
# Feel free to rename the models, but don't rename db_table values or field names.
from django.db import models


class Adjuster(models.Model):
    employeeid = models.IntegerField(db_column='EmployeeID', primary_key=True)  # Field name made lowercase.
    enduserid = models.OneToOneField('Enduser', models.DO_NOTHING, db_column='EndUserID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'adjuster'


class Bankaccount(models.Model):
    accountid = models.IntegerField(db_column='AccountID', primary_key=True)  # Field name made lowercase.
    institutionnumber = models.CharField(db_column='InstitutionNumber', max_length=10, blank=True, null=True)  # Field name made lowercase.
    transfernumber = models.CharField(db_column='TransferNumber', max_length=10, blank=True, null=True)  # Field name made lowercase.
    certificateid = models.ForeignKey('Policyholder', models.DO_NOTHING, db_column='CertificateID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'bankaccount'


class Beneficiary(models.Model):
    pk = models.CompositePrimaryKey('certificateid', 'fullname')
    certificateid = models.ForeignKey('Policyholder', models.DO_NOTHING, db_column='CertificateID')  # Field name made lowercase.
    fullname = models.CharField(db_column='FullName', max_length=100)  # Field name made lowercase.
    relationtopolicyholder = models.CharField(db_column='RelationToPolicyholder', max_length=50, blank=True, null=True)  # Field name made lowercase.
    dateofbirth = models.DateField(db_column='DateOfBirth', blank=True, null=True)  # Field name made lowercase.
    gender = models.CharField(db_column='Gender', max_length=20, blank=True, null=True)  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'beneficiary'


class Benefits(models.Model):
    benefitsid = models.IntegerField(db_column='BenefitsID', primary_key=True)  # Field name made lowercase.
    benefitcoverage = models.DecimalField(db_column='BenefitCoverage', max_digits=12, decimal_places=2, blank=True, null=True)  # Field name made lowercase.
    benefittype = models.CharField(db_column='BenefitType', max_length=50, blank=True, null=True)  # Field name made lowercase.
    policyid = models.ForeignKey('Insurancepolicy', models.DO_NOTHING, db_column='PolicyID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'benefits'


class Claim(models.Model):
    claimid = models.IntegerField(db_column='ClaimID', primary_key=True)  # Field name made lowercase.
    submissiondate = models.DateField(db_column='SubmissionDate', blank=True, null=True)  # Field name made lowercase.
    servicedate = models.DateField(db_column='ServiceDate', blank=True, null=True)  # Field name made lowercase.
    claimstatus = models.CharField(db_column='ClaimStatus', max_length=30, blank=True, null=True)  # Field name made lowercase.
    submittedtotal = models.DecimalField(db_column='SubmittedTotal', max_digits=12, decimal_places=2, blank=True, null=True)  # Field name made lowercase.
    claimantname = models.CharField(db_column='ClaimantName', max_length=100, blank=True, null=True)  # Field name made lowercase.
    paymentid = models.ForeignKey('Payout', models.DO_NOTHING, db_column='PaymentID', blank=True, null=True)  # Field name made lowercase.
    providerid = models.ForeignKey('Serviceprovider', models.DO_NOTHING, db_column='ProviderID')  # Field name made lowercase.
    policyid = models.ForeignKey('Insurancepolicy', models.DO_NOTHING, db_column='PolicyID')  # Field name made lowercase.
    employeeid = models.ForeignKey(Adjuster, models.DO_NOTHING, db_column='EmployeeID')  # Field name made lowercase.
    certificateid = models.ForeignKey('Policyholder', models.DO_NOTHING, db_column='CertificateID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'claim'


class Claimdocument(models.Model):
    claimid = models.OneToOneField(Claim, models.DO_NOTHING, db_column='ClaimID', primary_key=True)  # Field name made lowercase.
    healthcard = models.CharField(db_column='HealthCard', max_length=50, blank=True, null=True)  # Field name made lowercase.
    testresults = models.CharField(db_column='TestResults', max_length=255, blank=True, null=True)  # Field name made lowercase.
    receipt = models.CharField(db_column='Receipt', max_length=255, blank=True, null=True)  # Field name made lowercase.
    diagnosisreport = models.CharField(db_column='DiagnosisReport', max_length=255, blank=True, null=True)  # Field name made lowercase.
    prescription = models.CharField(db_column='Prescription', max_length=255, blank=True, null=True)  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'claimdocument'


class Enduser(models.Model):
    enduserid = models.IntegerField(db_column='EndUserID', primary_key=True)  # Field name made lowercase.
    email = models.CharField(db_column='Email', unique=True, max_length=100)  # Field name made lowercase.
    fullname = models.CharField(db_column='FullName', max_length=100)  # Field name made lowercase.
    phonenumber = models.CharField(db_column='PhoneNumber', max_length=20, blank=True, null=True)  # Field name made lowercase.
    dateofbirth = models.DateField(db_column='DateofBirth', blank=True, null=True)  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'enduser'


class Insurancepolicy(models.Model):
    policyid = models.IntegerField(db_column='PolicyID', primary_key=True)  # Field name made lowercase.
    description = models.CharField(db_column='Description', max_length=255, blank=True, null=True)  # Field name made lowercase.
    effectiveperiod = models.CharField(db_column='EffectivePeriod', max_length=100, blank=True, null=True)  # Field name made lowercase.
    familycoverage = models.IntegerField(db_column='FamilyCoverage', blank=True, null=True)  # Field name made lowercase.
    certificateid = models.ForeignKey('Policyholder', models.DO_NOTHING, db_column='CertificateID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'insurancepolicy'


class Payout(models.Model):
    paymentid = models.IntegerField(db_column='PaymentID', primary_key=True)  # Field name made lowercase.
    reimbursedamount = models.DecimalField(db_column='ReimbursedAmount', max_digits=12, decimal_places=2)  # Field name made lowercase.
    percentagereimbursed = models.DecimalField(db_column='PercentageReimbursed', max_digits=5, decimal_places=2, blank=True, null=True)  # Field name made lowercase.
    paymentdate = models.DateField(db_column='PaymentDate', blank=True, null=True)  # Field name made lowercase.
    accountid = models.ForeignKey(Bankaccount, models.DO_NOTHING, db_column='AccountID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'payout'


class Policyholder(models.Model):
    certificateid = models.IntegerField(db_column='CertificateID', primary_key=True)  # Field name made lowercase.
    gender = models.CharField(db_column='Gender', max_length=20, blank=True, null=True)  # Field name made lowercase.
    enduserid = models.OneToOneField(Enduser, models.DO_NOTHING, db_column='EndUserID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'policyholder'


class Premiumpayment(models.Model):
    pk = models.CompositePrimaryKey('accountid', 'paymentdate')
    accountid = models.ForeignKey(Bankaccount, models.DO_NOTHING, db_column='AccountID')  # Field name made lowercase.
    paymentdate = models.DateField(db_column='PaymentDate')  # Field name made lowercase.
    paymentamount = models.DecimalField(db_column='PaymentAmount', max_digits=12, decimal_places=2)  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'premiumpayment'


class Providesservice(models.Model):
    pk = models.CompositePrimaryKey('policyid', 'providerid')
    policyid = models.ForeignKey(Insurancepolicy, models.DO_NOTHING, db_column='PolicyID')  # Field name made lowercase.
    providerid = models.ForeignKey('Serviceprovider', models.DO_NOTHING, db_column='ProviderID')  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'providesservice'


class Serviceprovider(models.Model):
    providerid = models.IntegerField(db_column='ProviderID', primary_key=True)  # Field name made lowercase.
    name = models.CharField(db_column='Name', max_length=100)  # Field name made lowercase.
    complyagreement = models.IntegerField(db_column='ComplyAgreement', blank=True, null=True)  # Field name made lowercase.

    class Meta:
        managed = False
        db_table = 'serviceprovider'


# ---------------------------------------------------------------------------
# Django-managed auth support (NOT part of the insurance schema).
#
# Everything above is generated by inspectdb from schema.sql and unmanaged.
# UserProfile below is hand-written and managed: Django creates its table
# (claims_userprofile) via migrate, alongside auth_user / django_session /
# authtoken_token. Keep it when re-running inspectdb.
# ---------------------------------------------------------------------------
from django.conf import settings  # noqa: E402


class UserProfile(models.Model):
    """Links a Django login to an EndUser in the insurance schema.

    The role is not stored here: it is derived from whether that EndUser is a
    PolicyHolder ("member") or an Adjuster ("adjuster").

    db_constraint=False: no MySQL foreign key to EndUser. seed.sql empties
    EndUser on every run, and a real FK from this table would block that
    DELETE. EndUserIDs in the seed data are fixed, so links survive reseeding.
    """
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                                related_name='profile')
    enduser = models.ForeignKey(Enduser, on_delete=models.DO_NOTHING, db_constraint=False,
                                db_column='EndUserID', related_name='+')

    def __str__(self):
        return f'{self.user.username} -> EndUser {self.enduser_id}'
