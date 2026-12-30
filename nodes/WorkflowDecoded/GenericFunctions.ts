import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IN8nHttpFullResponse,
	IWebhookFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

export const BASE_URL = 'https://app.workflowdecoded.in/api/v1';

const CREDENTIAL = 'workflowDecodedApi';

/** Each API key may make 120 calls a minute. A longer list of items waits for its turn instead of stopping halfway. */
const MAX_TRIES = 4;
const LONGEST_WAIT_SECONDS = 60;

type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions | IWebhookFunctions;

export interface Template {
	name: string;
	language: string;
	category: string;
	body: string;
	values_needed: number;
	value_names: string[];
	header_needs_value: boolean;
	buttons_needing_value: Array<{ index: number; kind: string; label: string }>;
}

function waitingTime(headers: IDataObject | undefined): number {
	const seconds = Number(headers?.['retry-after'] ?? 0);
	return Math.min(LONGEST_WAIT_SECONDS, seconds > 0 ? seconds : 5) * 1000;
}

/** How to get on after the app has said no. What happened comes from the app itself, in plain words. */
function howToSolve(status: number): string | undefined {
	if (status === 401) {
		return 'Check the API key in your Workflow Decoded credential. Keys are made and deleted in the app, under API & webhooks.';
	}
	if (status === 429) {
		return 'Each API key can make 120 calls a minute. Send fewer items at a time, or add a Wait node between batches.';
	}
	if (status === 503) {
		return "WhatsApp asked for a short break. Turn on 'Retry On Fail' in the settings of this node, or run it again in a minute.";
	}
	return undefined;
}

async function call(
	context: Context,
	options: IHttpRequestOptions,
	itemIndex?: number,
): Promise<IN8nHttpFullResponse> {
	for (let tries = 1; ; tries++) {
		const response = (await context.helpers.httpRequestWithAuthentication.call(
			context,
			CREDENTIAL,
			{
				...options,
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			},
		)) as IN8nHttpFullResponse;

		if (response.statusCode < 400) {
			return response;
		}
		if (response.statusCode === 429 && tries < MAX_TRIES) {
			await sleep(waitingTime(response.headers as IDataObject));
			continue;
		}

		const body = readBody(response.body);
		throw new NodeApiError(context.getNode(), body as JsonObject, {
			message: (body.error as string) || `Workflow Decoded answered ${response.statusCode}`,
			description: howToSolve(response.statusCode),
			httpCode: String(response.statusCode),
			itemIndex,
		});
	}
}

/** The answer to a file download is binary, also when it says why there is no file. */
function readBody(body: unknown): IDataObject {
	const text = Buffer.isBuffer(body)
		? body.toString('utf8')
		: body instanceof ArrayBuffer
			? Buffer.from(body).toString('utf8')
			: body;
	if (typeof text === 'string') {
		try {
			return JSON.parse(text) as IDataObject;
		} catch {
			return {};
		}
	}
	return (text ?? {}) as IDataObject;
}

export async function apiRequest(
	this: Context,
	method: IHttpRequestMethods,
	endpoint: string,
	body?: IDataObject,
	qs?: IDataObject,
	itemIndex?: number,
): Promise<IDataObject> {
	const response = await call(
		this,
		{ method, url: `${BASE_URL}${endpoint}`, body, qs, json: true },
		itemIndex,
	);
	return readBody(response.body);
}

/** Every page of a list, or the first items up to a limit. */
export async function apiRequestAllItems(
	this: Context,
	property: string,
	endpoint: string,
	qs: IDataObject,
	limit: number,
	itemIndex?: number,
): Promise<IDataObject[]> {
	const items: IDataObject[] = [];
	const perPage = Math.min(100, limit);
	let page = 1;
	let pages: number;
	do {
		const answer = await apiRequest.call(
			this,
			'GET',
			endpoint,
			undefined,
			{ ...qs, page, per_page: perPage },
			itemIndex,
		);
		items.push(...((answer[property] as IDataObject[]) ?? []));
		pages = Number(answer.pages ?? 1);
		page++;
	} while (page <= pages && items.length < limit);

	return items.slice(0, limit);
}

export async function downloadMedia(
	this: IExecuteFunctions | IWebhookFunctions,
	messageId: string,
	itemIndex?: number,
): Promise<{ data: Buffer; mimeType: string; fileName: string }> {
	const response = await call(
		this,
		{
			method: 'GET',
			url: `${BASE_URL}/messages/${encodeURIComponent(messageId)}/media`,
			encoding: 'arraybuffer',
			json: false,
		},
		itemIndex,
	);
	const headers = response.headers as IDataObject;
	const mimeType = String(headers['content-type'] ?? 'application/octet-stream')
		.split(';')[0]
		.trim();

	return {
		data: Buffer.from(response.body as unknown as ArrayBuffer),
		mimeType,
		fileName: fileNameFrom(
			headers['content-disposition'] as string | undefined,
			messageId,
			mimeType,
		),
	};
}

function fileNameFrom(
	disposition: string | undefined,
	messageId: string,
	mimeType: string,
): string {
	const name = disposition?.match(/filename="?([^";]+)"?/i)?.[1]?.trim();
	return name || `message-${messageId}.${mimeType.split('/')[1]?.split('+')[0] || 'bin'}`;
}

/** The contact fields people use most, ten at the most. */
export function simplifyContact(contact: IDataObject): IDataObject {
	return {
		id: contact.id,
		phone: contact.phone,
		name: contact.name,
		email: contact.email,
		city: contact.city,
		company: contact.company,
		stage: contact.stage,
		tags: contact.tags,
		details: contact.details,
		unsubscribed: contact.unsubscribed,
	};
}

/** "Hot, website" and ["Hot", "website"] both become a list of tags. */
export function toList(value: unknown): string[] {
	const list = Array.isArray(value) ? value : String(value ?? '').split(',');
	return list.map((entry) => String(entry).trim()).filter((entry) => entry !== '');
}
