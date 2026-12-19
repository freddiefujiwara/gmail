# gmail
Web frontend for gmail-gas

## WebMCP (tools for AI agents)

The page registers read-only [WebMCP](https://developer.chrome.com/docs/ai/webmcp) tools, so an AI agent in the browser can read mail without clicking through the screen. They use the session you already signed in with and the existing gmail-gas read actions. They never send, reply, or change mail.

| Tool | Returns |
| --- | --- |
| `search_mail` | Thread summaries for a Gmail search query (subject, sender, date, snippet, unread), 25 per page |
| `get_thread` | One thread with each message's sender, recipients, date, trimmed body, and attachment names |
| `get_message` | One email with sender, recipients, date, and trimmed body |

All tools are marked read-only and as untrusted content, because mail is written by other people. WebMCP is a Chrome origin trial: the tools only appear in Chrome with the WebMCP flag turned on, or after an origin-trial token is added to the page. Other browsers are not affected. If you are not signed in, each tool returns `{ "error": "..." }`.
