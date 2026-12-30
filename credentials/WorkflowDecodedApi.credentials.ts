import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class WorkflowDecodedApi implements ICredentialType {
	name = 'workflowDecodedApi';

	displayName = 'Workflow Decoded API';

	icon: Icon = {
		light: 'file:../icons/workflowDecoded.svg',
		dark: 'file:../icons/workflowDecoded.dark.svg',
	};

	documentationUrl = 'https://workflowdecoded.in/whatsapp-for-n8n.html#connect';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'The app shows a key only once, when you create it',
			hint: 'In the Workflow Decoded app, tap your initial, choose "API & webhooks" and create a key. It starts with wd_live_.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://app.workflowdecoded.in/api/v1',
			url: '/me',
		},
	};
}
