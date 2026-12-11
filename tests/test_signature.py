"""Anforderung 2 – Meldungen mit ungültiger Signatur werden abgelehnt (Prüfung selbst)."""

import json

from meta.signature import sign, verify_signature

SECRET = "test-app-secret"
BODY = json.dumps({"object": "page", "entry": []}).encode()


def test_akzeptiert_eine_korrekte_signatur():
    assert verify_signature(BODY, sign(BODY, SECRET), SECRET) is None


def test_lehnt_eine_fehlende_signatur_ab():
    assert verify_signature(BODY, None, SECRET) == "missing"
    assert verify_signature(BODY, "", SECRET) == "missing"


def test_lehnt_ein_ungueltiges_format_ab():
    assert verify_signature(BODY, "sha1=abc", SECRET) == "malformed"
    assert verify_signature(BODY, "sha256=xyz", SECRET) == "malformed"


def test_lehnt_eine_signatur_mit_falschem_app_secret_ab():
    assert verify_signature(BODY, sign(BODY, "anderes-secret"), SECRET) == "mismatch"


def test_lehnt_einen_nachtraeglich_veraenderten_body_ab():
    signature = sign(BODY, SECRET)
    tampered = BODY.replace(b"page", b"user")
    assert verify_signature(tampered, signature, SECRET) == "mismatch"


def test_prueft_die_roh_bytes():
    # Gleicher Inhalt, andere Formatierung – die Signatur gilt nur für die exakten Bytes.
    signature = sign(BODY, SECRET)
    reformatted = json.dumps(json.loads(BODY), indent=2).encode()
    assert verify_signature(reformatted, signature, SECRET) == "mismatch"
