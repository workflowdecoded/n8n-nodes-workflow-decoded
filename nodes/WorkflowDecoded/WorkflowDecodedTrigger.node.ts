import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { apiRequest, downloadMedia } from './GenericFunctions';

/** Every call is signed with the secret that only this workflow and the app know. */
function isSigned(rawBody: Buffer | undefined, signature: unknown, secret: unknown): boolean {
	if (!rawBody || typeof signature !== 'string' || typeof secret !== 'string' || !secret) {
		return false;
	}
	const expected = Buffer.from(
		`sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`,
	);
	const given = Buffer.from(signature);
	return given.length === expected.length && timingSafeEqual(given, expected);
}

function sameEvents(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((event) => b.includes(event));
}

export class WorkflowDecodedTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Workflow Decoded Trigger',
		name: 'workflowDecodedTrigger',
		icon: {
			light: 'file:../../icons/workflowDecoded.svg',
			dark: 'file:../../icons/workflowDecoded.dark.svg',
		},
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].map((event) => event.replace(".", " ")).join(", ")}}',
		description:
			'Starts the workflow when a WhatsApp message arrives or a contact, order or cart changes in Workflow Decoded',
		eventTriggerDescription:
			"Now do what you chose under 'Trigger On', e.g. send a WhatsApp message to your business number",
		defaults: { name: 'Workflow Decoded Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'workflowDecodedApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['message.received'],
				description: 'What starts the workflow',
				options: [
					{
						name: 'Catalog Order Paid',
						value: 'order.paid',
						description: 'A customer paid an order inside WhatsApp',
						action: 'On catalog order paid',
					},
					{
						name: 'Catalog Order Received',
						value: 'order.received',
						description: 'A customer sent a cart from your WhatsApp catalog',
						action: 'On catalog order received',
					},
					{
						name: 'Contact Created',
						value: 'contact.created',
						description: 'A new contact was added, by hand, by a lead form or by a first message',
						action: 'On contact created',
					},
					{
						name: 'Message Received',
						value: 'message.received',
						description: 'A customer sent a WhatsApp message',
						action: 'On message received',
					},
					{
						name: 'Message Sent by Your Team',
						value: 'message.sent',
						description: 'Someone on your team replied from the inbox or from the phone',
						action: 'On message sent by your team',
					},
					{
						name: 'Message Status Updated',
						value: 'message.status',
						description: 'A message you sent was delivered or read, or did not arrive',
						action: 'On message status updated',
					},
					{
						name: 'Stage Updated',
						value: 'stage.changed',
						description: 'A contact moved to another lead stage',
						action: 'On stage updated',
					},
					{
						name: 'Store Cart Updated',
						value: 'store.cart',
						description:
							'A cart in your Shopify or WooCommerce store was left behind, or bought after a reminder',
						action: 'On store cart updated',
					},
					{
						name: 'Store Order Updated',
						value: 'store.order',
						description:
							'An order in your Shopify or WooCommerce store was placed, paid, shipped or canceled',
						action: 'On store order updated',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'Download Media',
						name: 'downloadMedia',
						type: 'boolean',
						default: true,
						description:
							"Whether to add the photo, video, voice note or document of a message to the output, in the binary field 'data'",
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const { webhookId, webhookSecret } = this.getWorkflowStaticData('node');
				if (!webhookId || !webhookSecret) {
					return false;
				}
				const url = this.getNodeWebhookUrl('default');
				const events = this.getNodeParameter('events') as string[];
				const answer = await apiRequest.call(this, 'GET', '/webhooks');

				return ((answer.webhooks ?? []) as IDataObject[]).some(
					(webhook) =>
						webhook.id === webhookId &&
						webhook.url === url &&
						webhook.active === true &&
						sameEvents(webhook.events as string[], events),
				);
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') as string;
				if (!url.startsWith('https://')) {
					throw new NodeOperationError(
						this.getNode(),
						'Workflow Decoded cannot reach this n8n yet. Give it a public address that starts with https:// and set it as N8N_WEBHOOK_URL.',
						{
							description: `The address is ${url} now. After you set N8N_WEBHOOK_URL (WEBHOOK_URL before n8n 2.30), restart n8n. n8n Cloud has a public address already.`,
						},
					);
				}
				// An address that is there already gets these events, and its secret comes back too.
				const answer = await apiRequest.call(this, 'POST', '/webhooks', {
					url,
					events: this.getNodeParameter('events') as string[],
				});
				const webhook = answer.webhook as IDataObject;
				const staticData = this.getWorkflowStaticData('node');
				staticData.webhookId = webhook.id;
				staticData.webhookSecret = webhook.secret;

				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				if (staticData.webhookId) {
					try {
						await apiRequest.call(this, 'DELETE', `/webhooks/${staticData.webhookId}`);
					} catch (error) {
						// 404: somebody deleted it in the app. 401: the API key was deleted, and its webhooks with it.
						if (!(error instanceof NodeApiError && ['401', '404'].includes(error.httpCode ?? ''))) {
							return false;
						}
					}
				}
				delete staticData.webhookId;
				delete staticData.webhookSecret;

				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject();
		const response = this.getResponseObject();
		const { webhookSecret } = this.getWorkflowStaticData('node');

		if (!isSigned(request.rawBody, this.getHeaderData()['x-wd-signature'], webhookSecret)) {
			response
				.status(401)
				.json({ ok: false, message: 'This call was not signed by Workflow Decoded.' });
			return { noWebhookResponse: true };
		}

		const { event, sent_at: sentAt, business, data } = this.getBodyData();
		if (event === 'test' && this.getMode() !== 'manual') {
			// Somebody pressed "Send a test" in the app: it only wants to know that the address answers.
			return { webhookResponse: { ok: true } };
		}

		const item: INodeExecutionData = {
			json: { event, sent_at: sentAt, business, ...(data as IDataObject) },
		};
		const message = (data as IDataObject | undefined)?.message as IDataObject | undefined;
		const { downloadMedia: withMedia } = this.getNodeParameter('options', {}) as IDataObject;

		if (withMedia && message?.has_media) {
			// The app waits ten seconds and then sends the event again, so it gets its answer before the download starts.
			response.status(200).json({ ok: true });
			try {
				const file = await downloadMedia.call(this, String(message.id));
				item.binary = {
					data: await this.helpers.prepareBinaryData(file.data, file.fileName, file.mimeType),
				};
			} catch (error) {
				// The message itself matters more than its file.
				item.json.media_error = (error as Error).message;
			}
			return { noWebhookResponse: true, workflowData: [[item]] };
		}

		return { workflowData: [[item]] };
	}
}
