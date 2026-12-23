from allauth.account.models import EmailAddress
from rest_framework.permissions import IsAuthenticated


class VerifiedSession(IsAuthenticated):
    def has_permission(self, request, view):
        return (
            super().has_permission(request, view)
            and EmailAddress.objects.filter(
                user=request.user,
                verified=True,
                email__iexact=request.user.email,
            ).exists()
        )
