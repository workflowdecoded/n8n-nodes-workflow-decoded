import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
	ResourceMapperField,
	ResourceMapperFields,
} from 'n8n-workflow';
import {
	jsonParse,
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	tryToParseDateTime,
} from 'n8n-workflow';

import { contactFields, contactOperations } from './descriptions/ContactDescription';
import { messageFields, messageOperations } from './descriptions/MessageDescription';
import { templateFields, templateOperations } from './descriptions/TemplateDescription';
import {
	apiRequest,
	apiRequestAllItems,
	downloadMedia,
	simplifyContact,
	type Template,
	toList,
} from './GenericFunctions';

/** A template is chosen as "name|language", because one name can exist in several languages. */
const LANGUAGE_MARK = '|';

const BODY_FIELD = 'body_';
const HEADER_FIELD = 'header';
const BUTTON_FIELD = 'button_';

function splitTemplate(value: string): { name: string; language?: string } {
	const [name, language] = value.split(LANGUAGE_MARK).map((part) => part.trim());
	return { name, language: language || undefined };
}

/** n8n shows about this many characters of a field's label. */
const LABEL_LENGTH = 26;

/** Whole words, as many as fit: the last ones of a text, or the first ones. */
function someWords(text: string, room: number, from: 'end' | 'start'): string {
	const words = text.split(' ');
	while (words.length > 0 && words.join(' ').length > room) {
		if (from === 'end') {
			words.shift();
		} else {
			words.pop();
		}
	}
	return words.join(' ');
}

/**
 * The words next to {{2}} say what belongs there: "your order {{2}}". Without words before it, the ones after it do:
 * "{{1}}, your order".
 */
function labelFor(body: string, name: string): string {
	const parts = body.replace(/\s+/g, ' ').split(/\{\{\s*(\w+)\s*\}\}/);
	const at = parts.findIndex((part, index) => index % 2 === 1 && part === name);
	const placeholder = `{{${name}}}`;
	if (at < 0) {
		return placeholder;
	}
	const room = LABEL_LENGTH - placeholder.length;
	const before = someWords(parts[at - 1], room, 'end').replace(/^[\s,.;:!?*_~)-]+/, '');
	if (/[\p{L}\p{N}\p{Sc}]/u.test(before)) {
		return `${before}${placeholder}`.trim();
	}
	return `${placeholder}${someWords(parts[at + 1], room, 'start')}`.trim();
}

async function getTemplates(
	context: ILoadOptionsFunctions | IExecuteFunctions,
): Promise<Template[]> {
	const answer = await apiRequest.call(context, 'GET', '/templates');
	return (answer.templates ?? []) as unknown as Template[];
}

/** What people filled in below the template, in the shape the app takes. */
function valuesFromFields(filled: IDataObject): IDataObject {
	const params: string[] = [];
	const buttons: IDataObject = {};
	const body: IDataObject = {};
	for (const [field, value] of Object.entries(filled)) {
		const text = value === null || value === undefined ? '' : String(value);
		if (field.startsWith(BODY_FIELD)) {
			params[Number(field.slice(BODY_FIELD.length))] = text;
		} else if (field.startsWith(BUTTON_FIELD)) {
			buttons[field.slice(BUTTON_FIELD.length)] = text;
		} else if (field === HEADER_FIELD) {
			body.header = text;
		}
	}
	if (params.length) {
		body.params = Array.from(params, (value) => value ?? '');
	}
	if (Object.keys(buttons).length) {
		body.buttons = buttons;
	}
	return body;
}

async function sendMessage(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject> {
	const body: IDataObject = { to: String(this.getNodeParameter('phone', i)) };

	if (operation === 'sendText') {
		body.text = String(this.getNodeParameter('text', i));
	} else if (operation === 'sendFile') {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const file: IDataObject = {
			url: String(this.getNodeParameter('fileUrl', i)),
			type: this.getNodeParameter('fileType', i) as string,
		};
		if (options.fileName) file.name = String(options.fileName);
		if (options.caption) file.caption = String(options.caption);
		body.file = file;
	} else {
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		const { name, language } = splitTemplate(
			String(this.getNodeParameter('template', i, '', { extractValue: true }) ?? ''),
		);
		if (!name) {
			throw new NodeOperationError(
				this.getNode(),
				"Choose a template in the 'Template' parameter",
				{
					itemIndex: i,
					description:
						'New templates are made in the Workflow Decoded app and show up here once WhatsApp has approved them.',
				},
			);
		}
		body.template = name;
		if (language) body.language = language;
		if (options.name) body.name = String(options.name);

		if (this.getNodeParameter('specifyValues', i) === 'json') {
			const typed = this.getNodeParameter('valuesJson', i, '{}') as string | IDataObject;
			const values =
				typeof typed === 'string'
					? jsonParse<IDataObject>(typed.trim() || '{}', {
							errorMessage: "'Values (JSON)' is not valid JSON",
						})
					: typed;
			if (values.params !== undefined) body.params = values.params;
			if (values.header !== undefined) body.header = String(values.header);
			if (values.buttons !== undefined) body.buttons = values.buttons;
		} else {
			Object.assign(
				body,
				valuesFromFields(
					(this.getNodeParameter('templateValues.value', i, {}) ?? {}) as IDataObject,
				),
			);
		}
	}

	const answer = await apiRequest.call(this, 'POST', '/messages', body, undefined, i);
	const message = (answer.message ?? {}) as IDataObject;
	const contact = (answer.contact ?? {}) as IDataObject;

	return { ...message, phone: contact.phone };
}

async function saveContact(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const fields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
	const body: IDataObject = { phone: String(this.getNodeParameter('phone', i)) };

	for (const key of ['name', 'email', 'city', 'company', 'notes', 'source', 'stage']) {
		// An expression can give a number, a missing value or an empty text here.
		if (![undefined, null, ''].includes(fields[key] as string)) body[key] = String(fields[key]);
	}
	if (toList(fields.tags).length) body.tags = toList(fields.tags);
	if (toList(fields.removeTags).length) body.remove_tags = toList(fields.removeTags);
	if (fields.unsubscribed) body.unsubscribed = true;

	const details = ((fields.details as IDataObject)?.detail ?? []) as Array<{
		name: string;
		value: string;
	}>;
	if (details.some((detail) => detail.name)) {
		body.details = Object.fromEntries(
			details.filter((detail) => detail.name).map((detail) => [detail.name, detail.value]),
		);
	}

	return await apiRequest.call(this, 'POST', '/contacts', body, undefined, i);
}

export class WorkflowDecoded implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Workflow Decoded',
		name: 'workflowDecoded',
		icon: {
			light: 'file:../../icons/workflowDecoded.svg',
			dark: 'file:../../icons/workflowDecoded.dark.svg',
		},
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Send WhatsApp messages and manage contacts with the Workflow Decoded WhatsApp app',
		defaults: { name: 'Workflow Decoded' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'workflowDecodedApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Contact', value: 'contact' },
					{ name: 'Message', value: 'message' },
					{ name: 'Template', value: 'template' },
				],
				default: 'message',
			},
			...contactOperations,
			...messageOperations,
			...templateOperations,
			...contactFields,
			...messageFields,
			...templateFields,
		],
	};

	methods = {
		loadOptions: {
			async getStages(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const answer = await apiRequest.call(this, 'GET', '/me');
				return ((answer.stages ?? []) as Array<{ key: string; name: string }>).map((stage) => ({
					name: stage.name,
					value: stage.key,
				}));
			},
		},
		listSearch: {
			async searchTemplates(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const wanted = (filter ?? '').toLowerCase();
				const templates = (await getTemplates(this))
					.filter((template) => `${template.name} ${template.body}`.toLowerCase().includes(wanted))
					.sort((a, b) => a.name.localeCompare(b.name) || a.language.localeCompare(b.language));

				return {
					results: templates.map((template) => ({
						name: `${template.name} (${template.language})`,
						value: `${template.name}${LANGUAGE_MARK}${template.language}`,
						description: template.body,
					})),
				};
			},
		},
		resourceMapping: {
			async getTemplateValues(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
				const { name, language } = splitTemplate(
					(this.getNodeParameter('template', '', { extractValue: true }) as string) ?? '',
				);
				const template = (await getTemplates(this)).find(
					(entry) => entry.name === name && (!language || entry.language === language),
				);
				const fields: ResourceMapperField[] = [];
				const add = (id: string, displayName: string) =>
					fields.push({
						id,
						displayName,
						required: true,
						defaultMatch: false,
						display: true,
						type: 'string',
					});

				if (template?.header_needs_value) {
					add(HEADER_FIELD, 'Heading');
				}
				template?.value_names.forEach((value, index) =>
					add(`${BODY_FIELD}${index}`, labelFor(template.body, value)),
				);
				template?.buttons_needing_value.forEach((button) =>
					add(`${BUTTON_FIELD}${button.index}`, `Button "${button.label}"`),
				);

				return {
					fields,
					emptyFieldsNotice: template
						? 'This template needs no values.'
						: 'Choose a template first.',
				};
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		for (let i = 0; i < items.length; i++) {
			try {
				const add = (entries: IDataObject | IDataObject[]) =>
					returnData.push(
						...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(entries), {
							itemData: { item: i },
						}),
					);

				if (resource === 'contact') {
					const simplify = this.getNodeParameter('simplify', i, true) as boolean;
					const shape = (contact: IDataObject) => (simplify ? simplifyContact(contact) : contact);

					if (operation === 'upsert') {
						const answer = await saveContact.call(this, i);
						add({ created: answer.created, ...shape(answer.contact as IDataObject) });
					} else if (operation === 'get') {
						const phone = this.getNodeParameter('phone', i) as string;
						const answer = await apiRequest.call(
							this,
							'GET',
							`/contacts/${phoneInAddress.call(this, phone, i)}`,
							undefined,
							undefined,
							i,
						);
						add(shape(answer.contact as IDataObject));
					} else {
						const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
						const qs: IDataObject = {};
						if (filters.stage) qs.stage = filters.stage;
						if (filters.tag) qs.tag = filters.tag;
						if (filters.updatedAfter)
							qs.updated_since = momentInUtc.call(this, filters.updatedAfter, i);
						const limit = this.getNodeParameter('returnAll', i)
							? Infinity
							: (this.getNodeParameter('limit', i) as number);
						add(
							(await apiRequestAllItems.call(this, 'contacts', '/contacts', qs, limit, i)).map(
								shape,
							),
						);
					}
				} else if (resource === 'message') {
					if (operation === 'getAll') {
						const phone = this.getNodeParameter('phone', i) as string;
						const answer = await apiRequest.call(
							this,
							'GET',
							`/contacts/${phoneInAddress.call(this, phone, i)}/messages`,
							undefined,
							{ limit: this.getNodeParameter('limit', i) as number },
							i,
						);
						add((answer.messages ?? []) as IDataObject[]);
					} else if (operation === 'download') {
						const messageId = this.getNodeParameter('messageId', i) as string;
						const field = this.getNodeParameter('binaryPropertyName', i) as string;
						const file = await downloadMedia.call(this, messageId, i);
						returnData.push({
							json: items[i].json,
							binary: {
								...items[i].binary,
								[field]: await this.helpers.prepareBinaryData(
									file.data,
									file.fileName,
									file.mimeType,
								),
							},
							pairedItem: { item: i },
						});
					} else {
						add(await sendMessage.call(this, operation, i));
					}
				} else {
					const templates = (await getTemplates(this)) as unknown as IDataObject[];
					add(
						this.getNodeParameter('returnAll', i)
							? templates
							: templates.slice(0, this.getNodeParameter('limit', i) as number),
					);
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

/** The number goes into the address of the call, so only its digits do. */
function phoneInAddress(this: IExecuteFunctions, phone: string, i: number): string {
	const digits = String(phone).replace(/\D/g, '').replace(/^00/, '');
	if (digits.length < 8 || digits.length > 16) {
		throw new NodeOperationError(
			this.getNode(),
			"The 'Phone Number' parameter is not a full mobile number",
			{ itemIndex: i, description: 'Type the number with its country code, e.g. +919876543210' },
		);
	}
	return digits;
}

/** A picked date has no time zone. It means the one of the workflow, as everywhere in n8n. */
function momentInUtc(this: IExecuteFunctions, value: unknown, i: number): string {
	try {
		return tryToParseDateTime(value, this.getTimezone()).toUTC().toISO() as string;
	} catch {
		throw new NodeOperationError(this.getNode(), "The 'Updated After' filter is not a date", {
			itemIndex: i,
			description: 'Pick a date, or use an expression such as {{ $now.minus({ days: 7 }) }}',
		});
	}
}
