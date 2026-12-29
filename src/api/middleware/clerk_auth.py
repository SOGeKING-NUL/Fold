"""
Clerk Authentication Middleware
================================
Validates Clerk JWT tokens and extracts user information.

How it works:
  1. On startup, we build a JWKS client pointing at your Clerk instance's
     /.well-known/jwks.json endpoint.
  2. When a token arrives (from an HTTP header or request),
     we fetch the matching public key from JWKS and verify the RS256 signature.
  3. The decoded JWT payload contains the Clerk user ID in the "sub" claim.

Requirements:
  - pip install PyJWT[crypto]   (this pulls in the `cryptography` package)
  - CLERK_SECRET_KEY env var
  - NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY env var
"""

import os
import base64
import logging
from typing import Optional

from fastapi import Request, HTTPException
from fastapi.security import HTTPBearer
from starlette.concurrency import run_in_threadpool
import jwt
from jwt import PyJWKClient

# Load environment variables before anything else
from api.config import _load_env_file
_load_env_file()

_logger = logging.getLogger(__name__)

security = HTTPBearer(auto_error=False)


def _clerk_domain_from_publishable_key(pk: str) -> str:
    """
    Extract the Clerk instance domain from the publishable key.

    Clerk publishable keys look like: pk_test_<base64-encoded-domain>
    The base64 part decodes to e.g. "assured-bullfrog-8.clerk.accounts.dev$"
    """
    try:
        parts = pk.split("_")
        if len(parts) >= 3:
            encoded = parts[2]
            # Add base64 padding if needed
            padding = 4 - len(encoded) % 4
            if padding != 4:
                encoded += "=" * padding
            domain = base64.b64decode(encoded).decode("utf-8").rstrip("$")
            return domain
    except Exception as e:
        _logger.warning("Could not parse Clerk domain from publishable key: %s", e)

    return "assured-bullfrog-8.clerk.accounts.dev"


class ClerkAuth:
    """
    Simple Clerk JWT verifier.

    Usage:
        payload = clerk_auth.verify_token(raw_jwt_string)
        # payload["sub"] is the Clerk user ID
    """

    def __init__(self):
        self.clerk_secret_key = os.getenv("CLERK_SECRET_KEY", "")
        self.clerk_publishable_key = os.getenv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "")

        if not self.clerk_secret_key:
            _logger.warning("CLERK_SECRET_KEY not set — auth will be disabled")

        # Derive the JWKS URL from the publishable key
        self.clerk_domain = _clerk_domain_from_publishable_key(self.clerk_publishable_key)
        self.jwks_url = f"https://{self.clerk_domain}/.well-known/jwks.json"
        _logger.info("Clerk JWKS URL: %s", self.jwks_url)

        # Build the JWKS client (it lazy-fetches keys on first use)
        try:
            self.jwks_client = PyJWKClient(self.jwks_url)
            _logger.info("JWKS client initialised successfully")
        except Exception as e:
            _logger.error("Failed to create JWKS client: %s", e)
            self.jwks_client = None

    # ── Token verification ─────────────────────────────────────────────

    def verify_token(self, token: str) -> Optional[dict]:
        """
        Verify a Clerk JWT and return the decoded payload, or None on failure.

        Steps:
          1. Use the JWKS client to fetch the public key that matches the
             token's "kid" header.
          2. Decode + verify the token (checks signature and expiry).
        """
        if not self.jwks_client:
            _logger.warning("JWKS client not initialised — cannot verify tokens")
            return None

        try:
            # Step 1: Get the RSA public key that signed this token
            signing_key = self.jwks_client.get_signing_key_from_jwt(token)

            # Step 2: Decode and verify. A token must carry an expiry; leeway covers clock drift.
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256"],
                leeway=60,
                options={"require": ["exp"]},
            )
            return payload

        except jwt.ExpiredSignatureError:
            _logger.warning("Token has expired")
            return None
        except jwt.InvalidTokenError as e:
            _logger.warning("Invalid token: %s", e)
            return None
        except Exception as e:
            # Log the FULL error so we never mis-diagnose the cause again
            _logger.error("Token verification failed: %s: %s", type(e).__name__, e)
            return None

    # ── FastAPI request helpers ────────────────────────────────────────

    async def get_current_user(self, request: Request) -> Optional[dict]:
        """
        Extract the Bearer token from an HTTP request, verify it,
        and return a user-info dict.
        """
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return None

        token = auth_header[len("Bearer "):]
        # In a thread: fetching the signing keys is blocking network I/O.
        payload = await run_in_threadpool(self.verify_token, token)
        if not payload:
            return None

        user_id = payload.get("sub")
        if not user_id:
            return None

        return {
            "clerk_user_id": user_id,
            "email": payload.get("email"),
            "full_name": payload.get("name"),
            "avatar_url": payload.get("picture"),
        }

    async def require_auth(self, request: Request) -> dict:
        """Like get_current_user but raises 401 if not authenticated."""
        user = await self.get_current_user(request)
        if not user:
            raise HTTPException(
                status_code=401,
                detail="Authentication required",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return user


# Global singleton — created once when the module is first imported
clerk_auth = ClerkAuth()
