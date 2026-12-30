import type { INodeProperties } from 'n8n-workflow';

const show = (operation: string[]) => ({ show: { resource: ['message'], operation } });

export const messageOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['message'] } },
		options: [
			{
				name: 'Download Media',
				value: 'download',
				description: 'Download the photo, video, voice note or document in a message',
				action: 'Download media from a message',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Retrieve the latest messages in the chat with a contact',
				action: 'Get many messages',
			},
			{
				name: 'Send File',
				value: 'sendFile',
				description: 'Send a document, image, video or audio file on WhatsApp',
				action: 'Send a file',
			},
			{
				name: 'Send Template',
				value: 'sendTemplate',
				description: 'Send an approved WhatsApp template, at any time',
				action: 'Send a template message',
			},
			{
				name: 'Send Text',
				value: 'sendText',
				description: 'Send a WhatsApp text within 24 hours of the last message from the contact',
				action: 'Send a text message',
			},
		],
		default: 'sendTemplate',
	},
];

export const messageFields: INodeProperties[] = [
	{
		displayName: 'Phone Number',
		name: 'phone',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. +919876543210',
		displayOptions: show(['sendTemplate', 'sendText', 'sendFile', 'getAll']),
		description: 'WhatsApp number of the contact, with country code',
	},

	// ----------------------------------
	//        message: sendTemplate
	// ----------------------------------
	{
		displayName: 'Template',
		name: 'template',
		type: 'resourceLocator',
		required: true,
		default: { mode: 'list', value: '' },
		displayOptions: show(['sendTemplate']),
		description: 'The approved template to send',
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				placeholder: 'Select a template...',
				typeOptions: { searchListMethod: 'searchTemplates', searchable: true },
			},
			{
				displayName: 'By Name',
				name: 'name',
				type: 'string',
				placeholder: 'e.g. order_update',
				hint: 'If the template exists in several languages, add the language: order_update|hi',
			},
		],
	},
	{
		displayName: 'Values',
		name: 'specifyValues',
		type: 'options',
		noDataExpression: true,
		default: 'fields',
		displayOptions: show(['sendTemplate']),
		description:
			'How to give the values that the template leaves open, such as a name or an order number',
		options: [
			{
				name: 'Fill In Below',
				value: 'fields',
				description: 'Shows a field for each value the chosen template needs',
			},
			{
				name: 'Using JSON',
				value: 'json',
				description: 'For templates that you choose with an expression',
			},
		],
	},
	{
		displayName: 'Template Values',
		name: 'templateValues',
		type: 'resourceMapper',
		noDataExpression: true,
		default: { mappingMode: 'defineBelow', value: null },
		required: true,
		displayOptions: {
			show: { resource: ['message'], operation: ['sendTemplate'], specifyValues: ['fields'] },
		},
		typeOptions: {
			loadOptionsDependsOn: ['template.value'],
			resourceMapper: {
				resourceMapperMethod: 'getTemplateValues',
				mode: 'add',
				fieldWords: { singular: 'value', plural: 'values' },
				addAllFields: true,
				supportAutoMap: false,
				multiKeyMatch: false,
			},
		},
	},
	{
		displayName: 'Values (JSON)',
		name: 'valuesJson',
		type: 'json',
		default: '{\n  "params": ["Rahul", "#1042"]\n}',
		displayOptions: {
			show: { resource: ['message'], operation: ['sendTemplate'], specifyValues: ['json'] },
		},
		description:
			'"params" fills {{1}}, {{2}} and so on, in order. Add "header" for a value in the heading, and "buttons", such as {"0": "abc"}, for a button that needs one.',
	},

	// ----------------------------------
	//        message: sendText, sendFile
	// ----------------------------------
	{
		displayName:
			"WhatsApp allows this only within 24 hours of the contact's last message. At any other time, use 'Send Template'.",
		name: 'windowNotice',
		type: 'notice',
		default: '',
		displayOptions: show(['sendText', 'sendFile']),
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		placeholder: 'e.g. Your order is packed and leaves today.',
		displayOptions: show(['sendText']),
		description: 'Up to 4,096 characters',
	},
	{
		displayName: 'File Type',
		name: 'fileType',
		type: 'options',
		default: 'document',
		displayOptions: show(['sendFile']),
		options: [
			{ name: 'Audio', value: 'audio' },
			{ name: 'Document', value: 'document' },
			{ name: 'Image', value: 'image' },
			{ name: 'Video', value: 'video' },
		],
	},
	{
		displayName: 'File URL',
		name: 'fileUrl',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. https://example.com/quotation.pdf',
		displayOptions: show(['sendFile']),
		description: 'Public link that starts with https://. WhatsApp fetches the file from there.',
	},

	// ----------------------------------
	//        message: getAll
	// ----------------------------------
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 100 },
		default: 50,
		displayOptions: show(['getAll']),
		description: 'Max number of results to return',
	},

	// ----------------------------------
	//        message: download
	// ----------------------------------
	{
		displayName: 'Message ID',
		name: 'messageId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. 345',
		displayOptions: show(['download']),
		description: "ID of a message with a file in it, where 'has_media' is true",
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		displayOptions: show(['download']),
		hint: 'The name of the output binary field to put the file in',
	},

	// ----------------------------------
	//        options
	// ----------------------------------
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(['sendTemplate']),
		options: [
			{
				displayName: 'Contact Name',
				name: 'name',
				type: 'string',
				default: '',
				placeholder: 'e.g. Nathan Smith',
				description: 'Name to save if this number is not one of your contacts yet',
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show(['sendFile']),
		options: [
			{
				displayName: 'Caption',
				name: 'caption',
				type: 'string',
				default: '',
				placeholder: 'e.g. Here is your quotation',
				description: 'Text under the file. WhatsApp shows no caption under audio.',
			},
			{
				displayName: 'File Name',
				name: 'fileName',
				type: 'string',
				default: '',
				placeholder: 'e.g. Quotation.pdf',
				description: 'Name the contact sees on a document',
			},
		],
	},
];
