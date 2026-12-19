# gmail
Web frontend for gmail-gas

## WebMCP (tools for AI agents)

The page registers [WebMCP](https://developer.chrome.com/docs/ai/webmcp) tools, so an AI agent in the browser can read and act on mail without clicking through the screen. They use the session you already signed in with (Google or a share link) and the existing gmail-gas actions, exactly as the screen calls them. Nothing works while you are not signed in.

Read tools (read-only, marked as untrusted content because mail is written by other people; they never mark mail as read):

| Tool | Returns |
| --- | --- |
| `search_mail` | Thread summaries for a Gmail search query (subject, sender, date, short snippet, unread), one page at a time |
| `get_thread` | One thread's messages (via `peek_thread`, so it stays unread) |
| `get_message` | One message (via `peek_message`, so it stays unread) |

Write tools (the same writes the screen can do):

| Tool | Does | gmail-gas actions |
| --- | --- | --- |
| `send_mail` | Sends a new mail, like the compose screen. **Sends real email to other people and cannot be undone**; needs `confirm: true`. In preview mode it only checks the mail. | `compose_status`, `prepare_compose`, `confirm_compose`, `send_status` |
| `reply_to_mail` | Replies to one message, like the reply screen. **Sends real email and cannot be undone**; needs `confirm: true`. In preview mode it only checks the reply. | `compose_status`, `peek_message`, `prepare_reply`, `confirm_reply`, `send_status` |
| `mark_thread_read` | Marks a thread as read, as opening it on the page does. Returns no mail content. | `thread_detail` |

Leaving `from` / `cc` out uses the same defaults as the screen. Issuing a share link is not a tool: it creates a sign-in link, which must not be handed to an agent.

Right before every request, and again after it returns, each write tool checks that the page is still signed in with the session saved on this device, that it has not expired, and that no other sign-in replaced it. Otherwise it stops and returns `{ "error": "..." }`, and nothing is shown on the screen. If the sign-in changes after a send request went out, the tool says the mail may already have been sent and must not be sent again. After a successful write the list is reloaded if it is on screen; forms you are typing in are left alone.

WebMCP is a Chrome origin trial: the tools only appear in Chrome with the WebMCP flag turned on, or after an origin-trial token is added to the page. Other browsers are not affected. The read tools drop their result and return `{ "error": "..." }` if you sign out or switch account while a request is running, so they never hand back the earlier account's mail.
