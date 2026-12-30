# Workflow Decoded for n8n

The official n8n node for the [Workflow Decoded WhatsApp app](https://workflowdecoded.in/whatsapp-api-platform.html), a shared team inbox and simple CRM on the official WhatsApp Business API. Send WhatsApp messages, keep contacts up to date, and start a workflow when a customer writes, orders or moves to another lead stage.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Trigger](#trigger) · [Examples](#examples) · [Good to know](#good-to-know) · [Compatibility](#compatibility) · [Resources](#resources)

![A lead form in n8n, then two Workflow Decoded nodes: save the contact, thank them on WhatsApp](https://raw.githubusercontent.com/workflowdecoded/n8n-nodes-workflow-decoded/main/docs/website-lead.png)

## Installation

In n8n, open **Settings → Community nodes → Install** and enter:

```
@workflowdecoded/n8n-nodes-workflow-decoded
```

The [installation guide](https://docs.n8n.io/integrations/community-nodes/installation-and-management) in the n8n documentation has more ways to install it. On n8n Cloud, you can only install community nodes that n8n has verified.

## Credentials

You need a Workflow Decoded account with your WhatsApp number connected. API keys and webhooks are part of every plan and of the [free 7-day trial](https://workflowdecoded.in/whatsapp-api-platform.html).

1. In the Workflow Decoded app, tap your initial and choose **API & webhooks**.
2. Type a name for the key, such as `n8n`, and press **Create key**. Copy the key straight away: it is shown only once. It starts with `wd_live_`.
3. In n8n, create a credential of the type **Workflow Decoded API**, paste the key and save. n8n tests it at once.

A key belongs to one business. If you look after several, add one credential for each.

## Operations

The **Workflow Decoded** node:

| Resource | Operation        | What it does                                                                                                                                             |
| -------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Message  | Send Template    | Sends one of your approved templates, at any time. Pick it from the list and fill in a field for each value it needs, including the heading and buttons. |
| Message  | Send Text        | Sends a plain text within 24 hours of the contact's last message.                                                                                        |
| Message  | Send File        | Sends a document, image, video or audio file from a link, within the same 24 hours.                                                                      |
| Message  | Get Many         | Reads the latest messages in the chat with a contact.                                                                                                    |
| Message  | Download Media   | Downloads the photo, video, voice note or document in a message.                                                                                         |
| Contact  | Create or Update | Adds a contact, or updates the one with that number: name, email, city, company, notes, lead stage, tags and your own fields.                            |
| Contact  | Get              | Finds a contact by phone number.                                                                                                                         |
| Contact  | Get Many         | Lists contacts, by lead stage, tag or time of the last change.                                                                                           |
| Template | Get Many         | Lists your approved templates and the values each one needs.                                                                                             |

The node also works as a tool for n8n's **AI Agent** node, for example to let an agent answer a customer on WhatsApp.

## Trigger

The **Workflow Decoded Trigger** node starts a workflow when:

- a customer sends a message (with the option to download its photo or file),
- a message you sent is delivered or read, or does not arrive,
- someone on your team replies from the inbox or from the phone,
- a contact is added, or moves to another lead stage,
- a customer orders from your WhatsApp catalog, or pays that order in WhatsApp,
- an order or cart in your connected Shopify or WooCommerce store changes.

There is nothing to copy between the two apps. When you publish or activate the workflow, the node adds its own webhook in Workflow Decoded, and it deletes it again when you switch the workflow off. Every call is signed, and the node ignores calls without a valid signature.

If n8n runs on your own server, it needs a public address that starts with `https://`, set as [`N8N_WEBHOOK_URL`](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/configuration-examples/configure-webhook-urls-with-reverse-proxy) (`WEBHOOK_URL` before n8n 2.30).

## Examples

Copy the content of a file, paste it into an empty workflow in n8n, and choose your credential.

### Thank website leads on WhatsApp

[`examples/website-lead.json`](https://github.com/workflowdecoded/n8n-nodes-workflow-decoded/blob/main/examples/website-lead.json): a lead form saves the person as a contact with the tag `website`, then sends an approved template with their name. Pick your own template in the last node.

![The Send Template screen: phone number, template, and a field for the name](https://raw.githubusercontent.com/workflowdecoded/n8n-nodes-workflow-decoded/main/docs/send-template.png)

### Answer a common question

[`examples/opening-hours.json`](https://github.com/workflowdecoded/n8n-nodes-workflow-decoded/blob/main/examples/opening-hours.json): when a customer asks about your timings, they get the answer. Your team still sees every message in the inbox.

![The trigger, a check for words like timing or open, and a node that sends the answer](https://raw.githubusercontent.com/workflowdecoded/n8n-nodes-workflow-decoded/main/docs/opening-hours.png)

## Good to know

- **The 24-hour rule.** WhatsApp allows texts and files only within 24 hours of the contact's last message. At any other time, send a template.
- **Unsubscribed contacts.** Marketing templates are not sent to people who unsubscribed. A workflow can unsubscribe a contact, but only a person can subscribe them again, in the app.
- **Limits.** Each API key can make 120 calls a minute. When a workflow goes over that, the node waits for its turn and carries on.
- **Phone numbers.** Use the country code, such as `+919876543210`. Indian numbers also work with 10 digits.
- **Costs.** This node is free. Meta bills WhatsApp messages to your own account, as always.

## Compatibility

Tested with n8n 1.123.113 and 2.50.22.

## Resources

- [Workflow Decoded API docs](https://workflowdecoded.in/whatsapp-api-docs.html)
- [WhatsApp API error codes, explained](https://workflowdecoded.in/whatsapp-api-error-codes.html)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- Questions: contact@workflowdecoded.in, or [open an issue](https://github.com/workflowdecoded/n8n-nodes-workflow-decoded/issues)

## License

[MIT](https://github.com/workflowdecoded/n8n-nodes-workflow-decoded/blob/main/LICENSE.md)

WhatsApp is a trademark of Meta Platforms, Inc. This node is made by Workflow Decoded and is not affiliated with Meta.
