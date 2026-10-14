import io
import unittest
from unittest.mock import Mock, patch

from server import public_target, PageText, fetch_page, fetch_feed


class PublicTargetTests(unittest.TestCase):
    def test_rejects_internal_urls(self):
        for url in (
            "http://localhost/",
            "http://127.0.0.1/",
            "http://169.254.169.254/latest/meta-data/",
            "http://api/health",
            "http://example.com:8787/",
            "http://user:pass@example.com/",
        ):
            with self.subTest(url=url), self.assertRaises(ValueError):
                public_target(url)

    @patch("server.socket.getaddrinfo")
    def test_rejects_private_dns_answer(self, lookup):
        lookup.return_value = [(None, None, None, None, ("10.0.0.3", 443))]
        with self.assertRaisesRegex(ValueError, "非公网"):
            public_target("https://example.com/page")

    @patch("server.socket.getaddrinfo")
    def test_pins_public_dns_answer(self, lookup):
        lookup.return_value = [(None, None, None, None, ("93.184.215.14", 443))]
        self.assertEqual(public_target("https://example.com/page"), ("https://example.com/page", "example.com", 443, "93.184.215.14"))

    def test_html_parser_discards_scripts_and_navigation(self):
        parser = PageText()
        parser.feed("<title>Report</title><nav>Menu</nav><article><h1>Result</h1><p>23% growth</p></article><script>ignore()</script>")
        self.assertIn("23% growth", "".join(parser.parts))
        self.assertNotIn("Menu", "".join(parser.parts))
        self.assertNotIn("ignore()", "".join(parser.parts))

    @patch("server.public_target")
    @patch("server.subprocess.Popen")
    def test_reads_a_large_component_page(self, popen, target):
        target.return_value = ("https://beui.dev/components/blocks/morphing-tabs", "beui.dev", 443, "104.21.73.147")
        html = b"<!--" + b"x" * 1_750_000 + b"--><title>Morphing Tabs</title><main>Morphing Tabs component</main>"
        popen.return_value.stdout = io.BytesIO(html + b"\n__REDSCOPE_FETCH_META__200|text/html; charset=utf-8")
        popen.return_value.returncode = 0
        popen.return_value.poll.return_value = 0
        result = fetch_page("https://beui.dev/components/blocks/morphing-tabs")
        self.assertEqual(result["title"], "Morphing Tabs")
        self.assertIn("Morphing Tabs component", result["content"])

    @patch("server.public_target")
    @patch("server.subprocess.Popen")
    def test_follows_a_public_redirect_after_revalidation(self, popen, target):
        target.side_effect = [
            ("https://jarin.me/", "jarin.me", 443, "104.21.73.147"),
            ("https://www.jarin.me/", "www.jarin.me", 443, "104.21.73.147"),
        ]
        def process(output):
            result = Mock()
            result.stdout = io.BytesIO(output)
            result.returncode = 0
            result.poll.return_value = 0
            return result
        popen.side_effect = [
            process(b"\n__REDSCOPE_FETCH_META__308|text/html|https://www.jarin.me/"),
            process(b"<title>Jarin</title><main>Portfolio</main>\n__REDSCOPE_FETCH_META__200|text/html|"),
        ]
        result = fetch_page("https://jarin.me")
        self.assertEqual(result["url"], "https://www.jarin.me/")
        self.assertEqual(result["title"], "Jarin")

    @patch("server.socket.getaddrinfo")
    @patch("server.subprocess.Popen")
    def test_redirect_to_internal_address_is_blocked(self, popen, lookup):
        lookup.return_value = [(None, None, None, None, ("93.184.215.14", 443))]
        process = Mock()
        process.stdout = io.BytesIO(b"\n__REDSCOPE_FETCH_META__302|text/html|http://127.0.0.1/private")
        process.returncode = 0
        process.poll.return_value = 0
        popen.return_value = process
        with self.assertRaisesRegex(ValueError, "不支持 IP 地址"):
            fetch_page("https://example.com/")
        self.assertEqual(popen.call_count, 1)


def fake_process(output):
    process = Mock()
    process.stdout = io.BytesIO(output)
    process.returncode = 0
    process.poll.return_value = 0
    return process


class FetchFeedTests(unittest.TestCase):
    @patch("server.public_target")
    @patch("server.subprocess.Popen")
    def test_returns_raw_xml_for_feed_content_types(self, popen, target):
        target.return_value = ("https://hnrss.org/frontpage", "hnrss.org", 443, "104.21.73.147")
        xml = b'<?xml version="1.0"?><rss><channel><item><title>A</title></item></channel></rss>'
        popen.return_value = fake_process(xml + b"\n__REDSCOPE_FETCH_META__200|application/rss+xml; charset=utf-8|")
        result = fetch_feed("https://hnrss.org/frontpage")
        self.assertEqual(result, {"url": "https://hnrss.org/frontpage", "content": xml.decode()})
        self.assertIn("Accept: application/rss+xml", " ".join(popen.call_args.args[0]))

    @patch("server.public_target")
    @patch("server.subprocess.Popen")
    def test_accepts_feeds_served_as_html_only_when_body_is_xml(self, popen, target):
        target.return_value = ("https://example.com/feed", "example.com", 443, "93.184.215.14")
        popen.return_value = fake_process(b"\xef\xbb\xbf<feed xmlns='http://www.w3.org/2005/Atom'></feed>\n__REDSCOPE_FETCH_META__200|text/html|")
        self.assertIn("<feed", fetch_feed("https://example.com/feed")["content"])
        popen.return_value = fake_process(b"<html><body>Not a feed</body></html>\n__REDSCOPE_FETCH_META__200|text/html|")
        with self.assertRaisesRegex(ValueError, "不是 RSS"):
            fetch_feed("https://example.com/feed")

    def test_feed_endpoint_uses_the_same_public_target_checks(self):
        with self.assertRaises(ValueError):
            fetch_feed("http://127.0.0.1/feed.xml")


if __name__ == "__main__":
    unittest.main()
