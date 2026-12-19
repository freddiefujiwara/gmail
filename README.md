# gmail
Web frontend for gmail-gas

## WebMCP (tools for AI agents)

The page registers a read-only [WebMCP](https://developer.chrome.com/docs/ai/webmcp) tool, so an AI agent in the browser can search mail without clicking through the screen. It uses the session you already signed in with and the existing gmail-gas `search_threads` action. It never sends, replies, or changes mail.

| Tool | Returns |
| --- | --- |
| `search_mail` | Thread summaries for a Gmail search query (subject, sender, date, short snippet, unread), one page at a time |

There is no tool that opens a thread or a message: gmail-gas `thread_detail` / `message_detail` mark the mail as read (as opening it on the screen should), and they have no option to skip that, so an agent reading through them would change the mailbox.

The tool is marked read-only and as untrusted content, because mail is written by other people. WebMCP is a Chrome origin trial: the tools only appear in Chrome with the WebMCP flag turned on, or after an origin-trial token is added to the page. Other browsers are not affected. If you are not signed in, the tool returns `{ "error": "..." }`. If you sign out or switch account while a search is still running, the tool drops that result and returns `{ "error": "..." }` instead, so it never hands back the earlier account's mail.
