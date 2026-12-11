"""Geheimnisse landen nicht im Log – auch nicht in Request-URLs."""

import logging

from leadflow.log_redaction import REDACTED, RedactSecretsFilter, redact


def test_schwaerzt_das_verify_token_in_beiden_schreibweisen():
    assert redact("/webhooks/meta?hub.verify_token=geheim&hub.challenge=1") == (
        f"/webhooks/meta?hub.verify_token={REDACTED}&hub.challenge=1"
    )
    assert "geheim" not in redact("?hub_verify_token=geheim")


def test_schwaerzt_access_token_und_appsecret_proof():
    text = redact("GET /v27.0/me?access_token=EAAB123&appsecret_proof=abc123")
    assert "EAAB123" not in text
    assert "abc123" not in text


def test_laesst_texte_ohne_geheimnisse_unveraendert():
    assert redact("/leads?kampagne=kampagne-a") == "/leads?kampagne=kampagne-a"


def test_filter_schwaerzt_auch_formatierte_logzeilen():
    record = logging.LogRecord(
        "x", logging.INFO, "", 0, '"GET %s" 200', ("/?access_token=EAAB",), None
    )
    RedactSecretsFilter().filter(record)
    assert "EAAB" not in record.getMessage()
