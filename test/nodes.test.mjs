// Runs the built nodes with a pretend n8n around them: npm run build && npm test
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { WorkflowDecoded } = require('../dist/nodes/WorkflowDecoded/WorkflowDecoded.node.js');
const {
	WorkflowDecodedTrigger,
} = require('../dist/nodes/WorkflowDecoded/WorkflowDecodedTrigger.node.js');

const node = {
	name: 'Workflow Decoded',
	type: 'test',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};
const answer = (body, statusCode = 200, headers = {}) => ({ statusCode, headers, body });

/** The parts of n8n that the nodes use. `reply` stands in for the app. */
function n8n(params, reply, more = {}) {
	const calls = [];
	return {
		calls,
		getNode: () => node,
		getInputData: () => more.items ?? [{ json: {} }],
		getNodeParameter: (name, item, fallback) => {
			const value = params[name];
			if (value !== undefined) return value;
			return typeof item === 'number' ? fallback : item;
		},
		getTimezone: () => 'Asia/Kolkata',
		getWorkflowStaticData: () => more.staticData ?? {},
		getNodeWebhookUrl: () => more.url ?? 'https://n8n.example.com/webhook/1/webhook',
		getMode: () => more.mode ?? 'trigger',
		continueOnFail: () => more.continueOnFail ?? false,
		helpers: {
			httpRequestWithAuthentication: async (credential, options) => {
				calls.push(options);
				return reply(options, calls.length);
			},
			returnJsonArray: (json) =>
				(Array.isArray(json) ? json : [json]).map((entry) => ({ json: entry })),
			constructExecutionMetaData: (entries, { itemData }) =>
				entries.map((entry) => ({ ...entry, pairedItem: itemData })),
			prepareBinaryData: async (data, fileName, mimeType) => ({
				data: data.toString(),
				fileName,
				mimeType,
			}),
		},
	};
}

const template = {
	name: 'order_update',
	language: 'en',
	category: 'UTILITY',
	body: 'Hi {{1}}, your order {{2}} is on its way.',
	values_needed: 2,
	value_names: ['1', '2'],
	header_needs_value: true,
	buttons_needing_value: [{ index: 0, kind: 'url', label: 'Track' }],
};

test('a template is sent with its values in order', async () => {
	const context = n8n(
		{
			resource: 'message',
			operation: 'sendTemplate',
			phone: 919876543210,
			template: 'order_update|en',
			specifyValues: 'fields',
			'templateValues.value': {
				body_1: '#1042',
				body_0: 'Rahul',
				header: 'Diwali',
				button_0: 'x1',
			},
		},
		() =>
			answer({ ok: true, message: { id: 1, status: 'sent' }, contact: { phone: '+919876543210' } }),
	);
	const [[item]] = await new WorkflowDecoded().execute.call(context);

	assert.deepEqual(context.calls[0].body, {
		to: '919876543210',
		template: 'order_update',
		language: 'en',
		params: ['Rahul', '#1042'],
		buttons: { 0: 'x1' },
		header: 'Diwali',
	});
	assert.deepEqual(item.json, { id: 1, status: 'sent', phone: '+919876543210' });
});

test('every value of a template gets a field that says what belongs there', async () => {
	const fieldsOf = async (body, value_names) => {
		const reply = () => answer({ ok: true, templates: [{ ...template, body, value_names }] });
		const context = n8n({ template: 'order_update|en' }, reply);
		const { fields } = await new WorkflowDecoded().methods.resourceMapping.getTemplateValues.call(
			context,
		);
		return fields.map((field) => field.displayName);
	};

	assert.deepEqual(await fieldsOf(template.body, ['1', '2']), [
		'Heading',
		'Hi {{1}}',
		'your order {{2}}',
		'Button "Track"',
	]);
	assert.deepEqual((await fieldsOf('Pay ₹{{ 1 }} by {{2}}', ['1', '2'])).slice(1, 3), [
		'Pay ₹{{1}}',
		'by {{2}}',
	]);
	// Names longer than a label must not keep n8n busy for ever.
	assert.deepEqual(
		(await fieldsOf('A{{a_very_long_name_for_a_value}}', ['a_very_long_name_for_a_value'])).slice(
			1,
			2,
		),
		['{{a_very_long_name_for_a_value}}'],
	);
});

test('what the app says when it refuses reaches the person', async () => {
	const context = n8n({ resource: 'contact', operation: 'get', phone: '+919876543210' }, () =>
		answer({ ok: false, error: 'No contact with that number.' }, 404),
	);

	await assert.rejects(new WorkflowDecoded().execute.call(context), {
		message: 'No contact with that number.',
		httpCode: '404',
	});
});

test('with "continue on error" the other items still go', async () => {
	const context = n8n(
		{ resource: 'message', operation: 'sendText', phone: '+919876543210', text: 'Hi' },
		(options, number) =>
			number === 1
				? answer({ ok: false, error: 'Not now.' }, 409)
				: answer({ ok: true, message: { status: 'sent' }, contact: {} }),
		{ items: [{ json: {} }, { json: {} }], continueOnFail: true },
	);
	const [items] = await new WorkflowDecoded().execute.call(context);

	assert.equal(items[0].json.error, 'Not now.');
	assert.equal(items[1].json.status, 'sent');
});

test('over the limit of calls it waits and tries again', async () => {
	const context = n8n(
		{ resource: 'contact', operation: 'get', phone: '+919876543210', simplify: false },
		(options, number) =>
			number === 1
				? answer({ ok: false, error: 'Too many calls this minute.' }, 429, { 'retry-after': '1' })
				: answer({ ok: true, contact: { id: 5 } }),
	);
	const [[item]] = await new WorkflowDecoded().execute.call(context);

	assert.equal(context.calls.length, 2);
	assert.equal(item.json.id, 5);
});

test('a picked date means the time zone of the workflow, and goes out in UTC', async () => {
	const context = n8n(
		{
			resource: 'contact',
			operation: 'getAll',
			returnAll: true,
			filters: { updatedAfter: '2026-12-25T00:00:00' },
		},
		() => answer({ ok: true, contacts: [], pages: 1 }),
	);
	await new WorkflowDecoded().execute.call(context);

	assert.equal(context.calls[0].qs.updated_since, '2026-12-24T18:30:00.000Z');
});

const secret = 'whsec_test';
const sign = (raw, key = secret) => `sha256=${createHmac('sha256', key).update(raw).digest('hex')}`;

async function receive(event, data, { signature, mode, reply, options } = {}) {
	const raw = JSON.stringify({
		event,
		business: { id: 7, name: 'Demo' },
		sent_at: '2026-12-30T10:00:00+00:00',
		data,
	});
	const said = {};
	const response = {
		status: (code) => {
			said.status = code;
			return { json: (body) => (said.body = body) };
		},
	};
	const context = n8n({ options }, reply, {
		staticData: { webhookId: 1, webhookSecret: secret },
		mode,
	});
	const result = await new WorkflowDecodedTrigger().webhook.call({
		...context,
		getRequestObject: () => ({ rawBody: Buffer.from(raw) }),
		getResponseObject: () => response,
		getHeaderData: () => ({ 'x-wd-signature': signature === undefined ? sign(raw) : signature }),
		getBodyData: () => JSON.parse(raw),
	});
	return { result, said };
}

test('a signed message starts the workflow', async () => {
	const { result } = await receive('message.received', {
		message: { id: 3, text: 'Hi' },
		contact: { phone: '+91…' },
	});

	assert.deepEqual(result.workflowData[0][0].json, {
		event: 'message.received',
		sent_at: '2026-12-30T10:00:00+00:00',
		business: { id: 7, name: 'Demo' },
		message: { id: 3, text: 'Hi' },
		contact: { phone: '+91…' },
	});
});

test('calls without the right signature start nothing', async () => {
	for (const signature of [
		null,
		'',
		'sha256=',
		sign('something else'),
		sign('{}', 'whsec_other'),
	]) {
		const { result, said } = await receive('message.received', { message: {} }, { signature });
		assert.equal(said.status, 401);
		assert.equal(result.workflowData, undefined);
	}
});

test('"Send a test" in the app only starts a workflow that is being tested', async () => {
	const data = { message: 'This is a test' };

	assert.equal((await receive('test', data)).result.workflowData, undefined);
	assert.equal(
		(await receive('test', data, { mode: 'manual' })).result.workflowData[0][0].json.event,
		'test',
	);
});

test('a file is added to the message, and a missing one does not stop it', async () => {
	const data = { message: { id: 3, has_media: true } };
	const file = () =>
		answer(Buffer.from('pdf'), 200, {
			'content-type': 'application/pdf',
			'content-disposition': 'attachment; filename="Quotation.pdf"',
		});
	const gone = () =>
		answer(Buffer.from('{"ok":false,"error":"WhatsApp no longer has this file."}'), 410);
	const options = { downloadMedia: true };

	const withFile = (await receive('message.received', data, { options, reply: file })).result
		.workflowData[0][0];
	assert.deepEqual(withFile.binary.data, {
		data: 'pdf',
		fileName: 'Quotation.pdf',
		mimeType: 'application/pdf',
	});

	const without = (await receive('message.received', data, { options, reply: gone })).result
		.workflowData[0][0];
	assert.equal(without.binary, undefined);
	assert.equal(without.json.media_error, 'WhatsApp no longer has this file.');
});

test('switching a workflow on and off adds and deletes its address', async () => {
	const {
		create,
		checkExists,
		delete: remove,
	} = new WorkflowDecodedTrigger().webhookMethods.default;
	const staticData = {};
	const events = ['message.received'];
	const url = 'https://n8n.example.com/webhook/1/webhook';
	const reply = ({ method }) =>
		method === 'POST'
			? answer({ ok: true, webhook: { id: 9, secret } }, 201)
			: method === 'GET'
				? answer({ ok: true, webhooks: [{ id: 9, url, active: true, events }] })
				: answer({ ok: false, error: 'No such webhook.' }, 404);
	const context = n8n({ events }, reply, { staticData, url });

	assert.equal(await checkExists.call(context), false);
	assert.equal(await create.call(context), true);
	assert.deepEqual(staticData, { webhookId: 9, webhookSecret: secret });
	assert.equal(await checkExists.call(context), true);
	// Somebody deleted it in the app already: switching off still works.
	assert.equal(await remove.call(context), true);
	assert.deepEqual(staticData, {});
	await assert.rejects(
		create.call(n8n({ events }, reply, { url: 'http://localhost:5678/webhook/1' })),
		/N8N_WEBHOOK_URL/,
	);
});
