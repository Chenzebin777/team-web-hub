"""Verify independently issued team passphrases without storing them on the server."""

from base64 import b64decode
from binascii import Error
from hashlib import sha256
from hmac import compare_digest
import json
import re


def passphrase_digest(value):
    return sha256(value.encode("utf-8")).hexdigest()


class TeamAccess:
    @classmethod
    def from_file(cls, path):
        return cls(json.loads(path.read_text(encoding="utf-8")))

    def __init__(self, members):
        if not isinstance(members, dict) or not members:
            raise ValueError("Team access file must contain at least one member.")
        self.members = {}
        for username, digest in members.items():
            if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]{0,38}", username):
                raise ValueError("Invalid team username.")
            if not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{64}", digest):
                raise ValueError("Invalid team passphrase digest.")
            self.members[username.lower()] = digest

    def identify(self, authorization):
        scheme, _, text = authorization.partition(" ")
        if scheme.lower() != "basic" or not 0 < len(text) <= 512:
            return None
        try:
            username, separator, password = b64decode(text, validate=True).decode("utf-8").partition(":")
        except (Error, UnicodeError, ValueError):
            return None
        if not separator:
            return None
        username = username.lower()
        expected = self.members.get(username)
        supplied = passphrase_digest(password)
        if compare_digest(supplied, expected or "0" * 64) and expected is not None:
            return username
        return None
