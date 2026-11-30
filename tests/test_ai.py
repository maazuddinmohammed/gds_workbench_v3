"""Tests for core/ai.py: why a streamed answer did not complete. The SDK only says it got no `response.completed`
event; the event the stream ended with says why (Nov 30, first deployment). The events are the SDK's own types, as
the provider sends them; no model is called (a live check against the OpenAI API showed a cut-off answer ending in
`response.incomplete` with the reason max_output_tokens)."""

from types import SimpleNamespace

from openai.types.responses import Response
from openai.types.responses.response import IncompleteDetails
from openai.types.responses.response_error import ResponseError

from core import ai


def ended(kind, **response):
    return SimpleNamespace(type=kind, response=Response.model_construct(**response))


def test_a_cut_off_answer_names_its_reason():
    end = ended("response.incomplete", status="incomplete", incomplete_details=IncompleteDetails(reason="content_filter"))
    assert ai.why(end) == "the answer was cut off (content_filter)."


def test_a_failed_answer_names_the_providers_error():
    end = ended("response.failed", status="failed", error=ResponseError(code="server_error", message="The server had an error."))
    assert ai.why(end) == "server_error: The server had an error."


def test_a_stream_with_no_end_says_the_connection_closed():
    assert ai.why(None) == "the connection closed before the model finished."
