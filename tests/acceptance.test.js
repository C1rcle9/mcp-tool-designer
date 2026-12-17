const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const rootDir = path.join(__dirname, '..');
const Model = require('../js/model.js');
const Schema = require('../js/schema.js');
const Storage = require('../js/storage.js');
const IO = require('../js/io.js');

function memoryStorage() {
  const map = new Map();
  let writes = 0;
  return {
    writes: function () { return writes; },
    getItem: function (key) { return map.has(key) ? map.get(key) : null; },
    setItem: function (key, value) {
      writes += 1;
      map.set(key, String(value));
    },
    raw: function (key) { return map.has(key) ? map.get(key) : null; },
  };
}

function findParam(nodes, name) {
  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i].name === name) return nodes[i];
  }
  return null;
}

function sampleTool() {
  return {
    name: 'place_order',
    description: '下单',
    title: '下单工具',
    inputSchema: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: '订单号' },
        quantity: { type: 'integer', description: '数量', default: 1, title: '数量' },
        paid: { type: 'boolean', description: '是否支付', default: false },
        note: { type: 'null', description: '占位' },
        score: { type: 'number', description: '评分', default: null },
        address: {
          type: 'object',
          description: '地址',
          additionalProperties: false,
          properties: {
            city: {
              type: 'string',
              description: '城市',
              enum: ['杭州', '上海'],
              default: '杭州',
              title: '城市',
            },
            street: { type: 'string', description: '街道' },
          },
          required: ['city'],
        },
        tags: {
          type: 'array',
          description: '标签',
          minItems: 1,
          uniqueItems: true,
          items: {
            type: 'object',
            description: '标签对象',
            properties: {
              label: { type: 'string', description: '文本' },
              values: {
                type: 'array',
                description: '数值',
                items: {
                  type: 'integer',
                  description: '一项',
                  enum: [1, 2, 3],
                },
              },
            },
            required: ['label'],
          },
        },
      },
      required: ['orderId', 'address', 'tags'],
    },
    outputSchema: {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
    },
    annotations: { readOnlyHint: false, title: '下单' },
  };
}

test('空白工具和新建参数能通过形态校验', () => {
  const draft = Model.createBlankDraft();
  assert.equal(Model.isWellFormedDraft(draft), true);
  const created = Model.addProperty(draft, null);
  assert.equal(created.role, 'property');
  assert.equal(created.name, 'param');
  const second = Model.addProperty(draft, null);
  assert.equal(second.name, 'param2');
  assert.equal(Model.isWellFormedDraft(draft), true);
});

test('生成的 JSON 固定为 name、description、inputSchema，必传名进入 required', () => {
  const draft = Model.createBlankDraft();
  draft.name = 'echo';
  draft.description = '回显';
  const message = Model.addProperty(draft, null);
  assert.equal(Model.renameParam(draft, message.id, 'message').ok, true);
  message.description = '文本';
  message.required = true;
  const times = Model.addProperty(draft, null);
  assert.equal(Model.renameParam(draft, times.id, 'times').ok, true);
  assert.equal(Model.setType(times, 'integer'), true);
  times.description = '次数';

  const json = Schema.toMcpJson(draft);
  assert.deepStrictEqual(Object.keys(json), ['name', 'description', 'inputSchema']);
  assert.equal(json.name, 'echo');
  assert.equal(json.description, '回显');
  assert.equal(json.inputSchema.type, 'object');
  assert.deepStrictEqual(Object.keys(json.inputSchema), ['type', 'properties', 'required']);
  assert.deepStrictEqual(json.inputSchema.required, ['message']);
  assert.equal(json.inputSchema.properties.message.type, 'string');
  assert.equal(json.inputSchema.properties.message.description, '文本');
  assert.equal(json.inputSchema.properties.times.type, 'integer');
  assert.equal(json.inputSchema.properties.times.description, '次数');
  assert.equal(Object.hasOwn(json.inputSchema.properties.times, 'required'), false);
  assert.equal(json.inputSchema.required.includes('times'), false);
  assert.equal(Schema.toPrettyJson(draft).includes(message.id), false);
});

test('required 按表单顺序收集，没有必传参数时不写 required', () => {
  const draft = Model.createBlankDraft();
  draft.name = 'order';
  draft.description = '排序';
  const names = ['c', 'a', 'b'];
  const required = { c: true, b: true };
  for (const name of names) {
    const node = Model.addProperty(draft, null);
    Model.renameParam(draft, node.id, name);
    node.required = !!required[name];
    node.description = name;
  }
  const json = Schema.toMcpJson(draft);
  assert.deepStrictEqual(json.inputSchema.required, ['c', 'b']);

  const optional = Model.createBlankDraft();
  optional.name = 'ping';
  optional.description = '';
  const flag = Model.addProperty(optional, null);
  Model.renameParam(optional, flag.id, 'flag');
  Model.setType(flag, 'boolean');
  flag.description = '开关';
  const ping = Schema.toMcpJson(optional);
  assert.equal(Object.hasOwn(ping.inputSchema, 'required'), false);
  assert.deepStrictEqual(ping.inputSchema.properties.flag, {
    type: 'boolean',
    description: '开关',
  });
});

test('七种类型和说明写入对应字段', () => {
  const draft = Model.createBlankDraft();
  draft.name = 'types';
  draft.description = '类型';
  const specs = [
    ['label', 'string', '文本'],
    ['count', 'number', '小数'],
    ['qty', 'integer', '整数'],
    ['ok', 'boolean', '是否'],
    ['box', 'object', '对象'],
    ['list', 'array', '列表'],
    ['empty', 'null', '空'],
  ];
  for (const [name, type, description] of specs) {
    const node = Model.addProperty(draft, null);
    Model.renameParam(draft, node.id, name);
    Model.setType(node, type);
    node.description = description;
  }
  const box = findParam(draft.parameters, 'box');
  const city = Model.addProperty(draft, box.id);
  Model.renameParam(draft, city.id, 'city');
  city.description = '城市';
  city.required = true;
  const list = findParam(draft.parameters, 'list');
  list.children[0].description = '元素';

  const json = Schema.toMcpJson(draft);
  assert.equal(json.inputSchema.properties.label.type, 'string');
  assert.equal(json.inputSchema.properties.label.description, '文本');
  assert.equal(json.inputSchema.properties.count.type, 'number');
  assert.equal(json.inputSchema.properties.count.description, '小数');
  assert.equal(json.inputSchema.properties.qty.type, 'integer');
  assert.equal(json.inputSchema.properties.ok.type, 'boolean');
  assert.equal(json.inputSchema.properties.empty.type, 'null');
  assert.equal(json.inputSchema.properties.empty.description, '空');
  assert.equal(json.inputSchema.properties.box.type, 'object');
  assert.equal(json.inputSchema.properties.box.description, '对象');
  assert.deepStrictEqual(json.inputSchema.properties.box.required, ['city']);
  assert.equal(json.inputSchema.properties.box.properties.city.description, '城市');
  assert.equal(json.inputSchema.properties.list.type, 'array');
  assert.equal(json.inputSchema.properties.list.description, '列表');
  assert.equal(json.inputSchema.properties.list.items.role, undefined);
  assert.equal(json.inputSchema.properties.list.items.type, 'string');
  assert.equal(json.inputSchema.properties.list.items.description, '元素');
  assert.equal(list.children[0].name, '');
  assert.equal(list.children[0].required, false);
});

test('嵌套 object 和 array 的 items 结构正确', () => {
  const imported = Schema.parseImport(JSON.stringify(sampleTool()));
  assert.equal(imported.ok, true);
  const draft = imported.draft;
  const tags = findParam(draft.parameters, 'tags');
  assert.equal(tags.children.length, 1);
  assert.equal(tags.children[0].role, 'items');
  assert.equal(tags.children[0].type, 'object');
  const label = findParam(tags.children[0].children, 'label');
  const values = findParam(tags.children[0].children, 'values');
  assert.equal(label.required, true);
  assert.equal(values.children[0].role, 'items');
  assert.equal(values.children[0].type, 'integer');

  const json = Schema.toMcpJson(draft);
  assert.equal(json.inputSchema.type, 'object');
  assert.deepStrictEqual(json.inputSchema.required, ['orderId', 'address', 'tags']);
  assert.equal(json.inputSchema.properties.address.type, 'object');
  assert.deepStrictEqual(json.inputSchema.properties.address.required, ['city']);
  assert.equal(json.inputSchema.properties.address.properties.street.type, 'string');
  assert.equal(json.inputSchema.properties.tags.items.type, 'object');
  assert.equal(json.inputSchema.properties.tags.items.properties.label.description, '文本');
  assert.deepStrictEqual(json.inputSchema.properties.tags.items.required, ['label']);
  assert.equal(json.inputSchema.properties.tags.items.properties.values.items.type, 'integer');
  assert.equal(json.inputSchema.properties.tags.items.properties.values.items.description, '一项');
  assert.deepStrictEqual(Object.keys(json.inputSchema.properties), [
    'orderId', 'quantity', 'paid', 'note', 'score', 'address', 'tags',
  ]);
});

test('导入后完整载入，修改再生成会反映修改并留下其余字段', () => {
  const current = Model.createBlankDraft();
  current.name = 'keep-me';
  const kept = Model.addProperty(current, null);
  Model.renameParam(current, kept.id, 'kept');
  const imported = Schema.applyImport(current, JSON.stringify(sampleTool()));
  assert.equal(imported.ok, true);
  assert.notEqual(imported.draft, current);
  assert.equal(current.name, 'keep-me');
  assert.equal(current.parameters[0].name, 'kept');

  const draft = imported.draft;
  assert.equal(draft.name, 'place_order');
  assert.equal(draft.description, '下单');
  assert.equal(findParam(draft.parameters, 'address').type, 'object');
  assert.equal(findParam(draft.parameters, 'tags').children[0].children.length, 2);

  draft.name = 'place_order_v2';
  draft.description = '创建订单';
  const city = findParam(findParam(draft.parameters, 'address').children, 'city');
  city.description = '城市名';
  city.required = false;
  const note = findParam(draft.parameters, 'note');
  assert.equal(Model.removeParam(draft, note.id), true);
  const verbose = Model.addProperty(draft, null);
  Model.renameParam(draft, verbose.id, 'verbose');
  Model.setType(verbose, 'boolean');
  verbose.description = '是否详细';
  verbose.required = true;
  const quantity = findParam(draft.parameters, 'quantity');
  quantity.description = '件数';

  const json = Schema.toMcpJson(draft);
  assert.equal(json.name, 'place_order_v2');
  assert.equal(json.description, '创建订单');
  assert.equal(json.inputSchema.properties.note, undefined);
  assert.equal(json.inputSchema.properties.quantity.description, '件数');
  assert.equal(json.inputSchema.properties.quantity.type, 'integer');
  assert.equal(json.inputSchema.properties.address.properties.city.description, '城市名');
  assert.equal(json.inputSchema.properties.address.required, undefined);
  assert.equal(json.inputSchema.properties.verbose.type, 'boolean');
  assert.equal(json.inputSchema.properties.verbose.description, '是否详细');
  assert.deepStrictEqual(json.inputSchema.required, ['orderId', 'address', 'tags', 'verbose']);
  assert.deepStrictEqual(json.inputSchema.properties.address.properties.city.enum, ['杭州', '上海']);
  assert.equal(json.inputSchema.properties.quantity.default, 1);
});

test('enum、default、title、outputSchema、annotations 会回到原位置', () => {
  const parsed = Schema.parseImport(JSON.stringify(sampleTool()));
  assert.equal(parsed.ok, true);
  const draft = parsed.draft;
  const quantity = findParam(draft.parameters, 'quantity');
  quantity.description = '件数';
  Model.setType(quantity, 'number');
  const city = findParam(findParam(draft.parameters, 'address').children, 'city');
  city.description = '城市名';
  const valuesItem = findParam(findParam(draft.parameters, 'tags').children[0].children, 'values').children[0];
  valuesItem.description = '单个数值';

  const json = Schema.toMcpJson(draft);
  assert.equal(json.inputSchema.properties.quantity.type, 'number');
  assert.equal(json.inputSchema.properties.quantity.description, '件数');
  assert.equal(json.inputSchema.properties.quantity.default, 1);
  assert.equal(json.inputSchema.properties.quantity.title, '数量');
  assert.equal(json.inputSchema.properties.paid.default, false);
  assert.equal(json.inputSchema.properties.score.default, null);
  assert.deepStrictEqual(json.inputSchema.properties.address.properties.city.enum, ['杭州', '上海']);
  assert.equal(json.inputSchema.properties.address.properties.city.default, '杭州');
  assert.equal(json.inputSchema.properties.address.properties.city.title, '城市');
  assert.equal(json.inputSchema.properties.address.additionalProperties, false);
  assert.equal(json.inputSchema.properties.tags.minItems, 1);
  assert.equal(json.inputSchema.properties.tags.uniqueItems, true);
  assert.deepStrictEqual(json.inputSchema.properties.tags.items.properties.values.items.enum, [1, 2, 3]);
  assert.equal(json.inputSchema.properties.tags.items.properties.values.items.description, '单个数值');
  assert.deepStrictEqual(json.outputSchema, sampleTool().outputSchema);
  assert.deepStrictEqual(json.annotations, sampleTool().annotations);
  assert.equal(json.title, '下单工具');
  assert.deepStrictEqual(Object.keys(json).slice(0, 3), ['name', 'description', 'inputSchema']);
});

test('删除参数时，它的附加字段一起消失', () => {
  const parsed = Schema.parseImport(JSON.stringify(sampleTool()));
  const city = findParam(findParam(parsed.draft.parameters, 'address').children, 'city');
  assert.equal(Model.removeParam(parsed.draft, city.id), true);
  const json = Schema.toMcpJson(parsed.draft);
  assert.equal(json.inputSchema.properties.address.properties.city, undefined);
  assert.equal(JSON.stringify(json).includes('杭州'), false);
  assert.equal(json.inputSchema.properties.address.required, undefined);
});

test('非法 JSON 或不是单个工具定义时报错，且不改当前表单', () => {
  const current = Model.createBlankDraft();
  current.name = 'stay';
  current.description = '保持不变';
  const kept = Model.addProperty(current, null);
  Model.renameParam(current, kept.id, 'kept');
  kept.description = '原参数';
  const snapshot = JSON.stringify(current);
  const valid = JSON.stringify({
    name: 'inner',
    description: '内部',
    inputSchema: { type: 'object', properties: {} },
  });
  const cases = [
    ['{', 'JSON 无法解析'],
    ['', 'JSON 无法解析'],
    ['null', '不是单个 MCP 工具定义'],
    ['[]', '不是单个 MCP 工具定义'],
    ['42', '不是单个 MCP 工具定义'],
    ['"tool"', '不是单个 MCP 工具定义'],
    [JSON.stringify({ tools: [] }), '外面包了一层 tools 数组'],
    [JSON.stringify({ tools: [JSON.parse(valid)] }), '外面包了一层 tools 数组'],
    [JSON.stringify({ tools: [JSON.parse(valid)], name: 'inner', inputSchema: { type: 'object', properties: {} } }), '外面包了一层 tools 数组'],
    [JSON.stringify([JSON.parse(valid)]), '不是单个 MCP 工具定义'],
    [JSON.stringify({ description: '没有名字', inputSchema: { type: 'object', properties: {} } }), '不是单个 MCP 工具定义'],
    [JSON.stringify({ name: 'x' }), '不是单个 MCP 工具定义'],
    [JSON.stringify({ name: 'x', inputSchema: { type: 'string' } }), 'inputSchema 必须是 type 为 object'],
    [JSON.stringify({ name: 'x', description: 1, inputSchema: { type: 'object', properties: {} } }), '工具描述必须是字符串'],
    [JSON.stringify({ name: 'x', inputSchema: { type: 'object', properties: { a: { description: '无类型' } } } }), '没有可编辑的类型'],
    [JSON.stringify({ name: 'x', inputSchema: { type: 'object', properties: { a: { type: 'array', description: '无 items' } } } }), '缺少可编辑的 items'],
    [JSON.stringify({ name: 'x', inputSchema: { type: 'object', properties: { a: { $ref: '#/defs/A' } } } }), '没有可编辑的类型'],
  ];

  for (const [text, expected] of cases) {
    const result = Schema.applyImport(current, text);
    assert.equal(result.ok, false, text);
    assert.equal(result.draft, current);
    assert.equal(JSON.stringify(current), snapshot);
    assert.equal(result.error.includes(expected), true, result.error + ' / ' + expected);
  }
});

test('带 BOM 和空白的单个工具定义可以导入', () => {
  const text = '\uFEFF\n' + JSON.stringify({
    name: 'ping',
    inputSchema: { type: 'object' },
  }) + '\n';
  const parsed = Schema.parseImport(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.draft.name, 'ping');
  assert.equal(parsed.draft.description, '');
  const json = Schema.toMcpJson(parsed.draft);
  assert.deepStrictEqual(json.inputSchema, { type: 'object', properties: {} });
});

test('同一层参数名不能重复，不同层可以同名', () => {
  const draft = Model.createBlankDraft();
  draft.name = 'names';
  draft.description = '';
  const first = Model.addProperty(draft, null);
  Model.renameParam(draft, first.id, 'city');
  const second = Model.addProperty(draft, null);
  const blocked = Model.renameParam(draft, second.id, 'city');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, '同一层参数名不能重复');
  assert.equal(second.name, 'param');
  assert.equal(Model.isSiblingNameTaken(draft, second.id, 'city'), true);
  assert.equal(Model.isSiblingNameTaken(draft, second.id, 'street'), false);

  Model.setType(first, 'object');
  const nested = Model.addProperty(draft, first.id);
  const nestedRename = Model.renameParam(draft, nested.id, 'city');
  assert.equal(nestedRename.ok, true);
  assert.equal(Model.isWellFormedDraft(draft), true);
  const json = Schema.toMcpJson(draft);
  assert.equal(json.inputSchema.properties.city.type, 'object');
  assert.equal(json.inputSchema.properties.city.properties.city.type, 'string');

  second.name = 'city';
  assert.equal(Model.hasDuplicateNames(draft), true);
  assert.equal(Model.isWellFormedDraft(draft), false);
  assert.throws(() => Schema.toMcpJson(draft), /同一层参数名不能重复/);

  const objectNode = Model.addProperty(Model.createBlankDraft(), null);
  Model.setType(objectNode, 'string');
  assert.equal(Model.addProperty({ parameters: [objectNode] }, objectNode.id), null);
});

test('array 的 items 节点不能删除；改类型会换掉子节点，但自身 extra 还在', () => {
  const draft = Model.createBlankDraft();
  draft.name = 'bag';
  draft.description = '';
  const tags = Model.addProperty(draft, null);
  Model.renameParam(draft, tags.id, 'tags');
  tags.extra = { title: '标签' };
  Model.setType(tags, 'object');
  const child = Model.addProperty(draft, tags.id);
  child.extra = { enum: ['a'] };
  Model.setType(tags, 'array');
  assert.equal(tags.extra.title, '标签');
  assert.equal(tags.children.length, 1);
  assert.equal(tags.children[0].role, 'items');
  assert.equal(Model.removeParam(draft, tags.children[0].id), false);
  assert.equal(tags.children.length, 1);
  const json = Schema.toMcpJson(draft);
  assert.equal(json.inputSchema.properties.tags.title, '标签');
  assert.equal(json.inputSchema.properties.tags.items.type, 'string');
  assert.equal(JSON.stringify(json).includes('"enum"'), false);
});

test('localStorage 保存整份草稿，损坏时用空白工具并提示无法恢复', () => {
  const backend = memoryStorage();
  const store = Storage.createStore(backend);
  const missing = store.load();
  assert.equal(missing.ok, true);
  assert.equal(missing.warning, '');
  assert.equal(backend.writes(), 0);
  assert.deepStrictEqual(missing.draft, Model.createBlankDraft());

  const parsed = Schema.parseImport(JSON.stringify(sampleTool()));
  store.save(parsed.draft);
  assert.equal(backend.writes(), 1);
  const raw = backend.raw(Storage.STORAGE_KEY);
  assert.equal(raw.includes(parsed.draft.parameters[0].id), true);
  assert.equal(raw.includes('"enum"'), true);
  assert.equal(raw.includes('outputSchema'), true);
  const loaded = store.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.warning, '');
  assert.deepStrictEqual(loaded.draft, parsed.draft);
  assert.deepStrictEqual(Schema.toMcpJson(loaded.draft).outputSchema, sampleTool().outputSchema);
  assert.equal(backend.writes(), 1);

  const broken = [
    '{',
    '',
    'null',
    '[]',
    JSON.stringify({ name: 'x' }),
    JSON.stringify({ name: '', description: '', parameters: {}, extra: {} }),
    JSON.stringify({ name: '', description: '', parameters: [], extra: [] }),
  ];
  for (const text of broken) {
    backend.setItem(Storage.STORAGE_KEY, text);
    const writes = backend.writes();
    const result = store.load();
    assert.equal(result.ok, false, text);
    assert.equal(result.warning, '本地草稿无法恢复');
    assert.deepStrictEqual(result.draft, Model.createBlankDraft());
    assert.equal(backend.raw(Storage.STORAGE_KEY), text);
    assert.equal(backend.writes(), writes);
  }

  const duplicate = Schema.parseImport(JSON.stringify({
    name: 'dup',
    description: '',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string', description: '城市' } },
    },
  })).draft;
  duplicate.parameters.push(JSON.parse(JSON.stringify(duplicate.parameters[0])));
  duplicate.parameters[1].id = Model.createId();
  duplicate.parameters[1].name = 'city';
  backend.setItem(Storage.STORAGE_KEY, JSON.stringify(duplicate));
  const refused = store.load();
  assert.equal(refused.ok, false);
  assert.equal(refused.warning, '本地草稿无法恢复');
  assert.equal(refused.draft.name, '');
});

test('复制和下载的内容就是 schema 生成的 JSON', async () => {
  const draft = Model.createBlankDraft();
  draft.name = 'get_weather';
  draft.description = '查询天气';
  const city = Model.addProperty(draft, null);
  Model.renameParam(draft, city.id, 'city');
  city.description = '城市';
  city.required = true;
  const text = Schema.toPrettyJson(draft);
  assert.deepStrictEqual(JSON.parse(text), Schema.toMcpJson(draft));

  let copied = '';
  const ok = await IO.copyText(text, {
    clipboard: {
      writeText: function (value) {
        copied = value;
        return Promise.resolve();
      },
    },
  });
  assert.equal(ok, true);
  assert.equal(copied, text);

  let areaValue = '';
  const fallbackOk = await IO.copyText(text, {
    clipboard: { writeText: function () { return Promise.reject(new Error('denied')); } },
    document: {
      body: { appendChild: function () {}, removeChild: function () {} },
      createElement: function () {
        const area = {
          style: {},
          setAttribute: function () {},
          select: function () {},
        };
        Object.defineProperty(area, 'value', {
          get: function () { return areaValue; },
          set: function (next) { areaValue = next; },
        });
        return area;
      },
      execCommand: function (command) { return command === 'copy'; },
    },
  });
  assert.equal(fallbackOk, true);
  assert.equal(areaValue, text);

  let blob = null;
  let link = null;
  const filename = IO.filenameForTool(draft.name);
  IO.downloadText(text, filename, {
    Blob: Blob,
    url: {
      createObjectURL: function (value) {
        blob = value;
        return 'blob:tool';
      },
      revokeObjectURL: function () {},
    },
    document: {
      body: { appendChild: function () {}, removeChild: function () {} },
      createElement: function () {
        link = { click: function () { this.clicked = true; }, remove: function () {} };
        return link;
      },
    },
  });
  assert.equal(filename, 'get_weather.json');
  assert.equal(IO.filenameForTool(''), 'mcp-tool.json');
  assert.equal(IO.filenameForTool('a/b:c'), 'a-b-c.json');
  assert.equal(IO.filenameForTool('  my tool.json  '), 'my tool.json');
  assert.equal(link.download, filename);
  assert.equal(link.clicked, true);
  assert.equal(await blob.text(), text);
});

test('页面不引入模块、打包或远端脚本，JSON 只由 schema.js 生成', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const files = ['model.js', 'schema.js', 'storage.js', 'io.js', 'app.js'];
  assert.doesNotMatch(html, /type\s*=\s*["']module["']/i);
  assert.doesNotMatch(html, /(?:src|href)\s*=\s*["']https?:/i);
  let cursor = -1;
  for (const file of files) {
    const marker = '<script src="js/' + file + '"></script>';
    const at = html.indexOf(marker);
    assert.equal(at > cursor, true, marker);
    cursor = at;
  }
  assert.equal(html.includes('css/app.css'), true);

  const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(packageJson.scripts.test, 'node --test tests/');
  assert.equal(packageJson.dependencies, undefined);

  for (const file of files) {
    const source = fs.readFileSync(path.join(rootDir, 'js', file), 'utf8');
    assert.doesNotMatch(source, /(^|\n)\s*import\s+/);
    assert.doesNotMatch(source, /(^|\n)\s*export\s+/);
    assert.doesNotMatch(source, /\brequire\s*\(/);
  }
  const app = fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8');
  const schema = fs.readFileSync(path.join(rootDir, 'js', 'schema.js'), 'utf8');
  assert.equal(app.includes('inputSchema'), false);
  assert.equal(app.includes('JSON.parse'), false);
  assert.equal(app.includes('JSON.stringify'), false);
  assert.equal(app.includes('toPrettyJson'), true);
  assert.equal(app.includes('applyImport'), true);
  assert.equal(schema.includes('function toMcpJson') || schema.includes('toMcpJson:'), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'css', 'app.css')), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'tests', 'acceptance.test.js')), true);
});

test('经典脚本和 Node require 生成同一份 JSON', () => {
  const sandbox = { console: console };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const file of ['model.js', 'schema.js', 'storage.js', 'io.js']) {
    const code = fs.readFileSync(path.join(rootDir, 'js', file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }
  assert.equal(typeof sandbox.McpSchema.parseImport, 'function');
  const text = JSON.stringify(sampleTool());
  const fromBrowser = sandbox.McpSchema.toMcpJson(sandbox.McpSchema.parseImport(text).draft);
  const fromNode = Schema.toMcpJson(Schema.parseImport(text).draft);
  assert.equal(JSON.stringify(fromBrowser), JSON.stringify(fromNode));

  const backend = memoryStorage();
  const store = sandbox.McpStorage.createStore(backend);
  store.save(sandbox.McpSchema.parseImport(text).draft);
  const loaded = store.load();
  assert.equal(loaded.ok, true);
  assert.equal(JSON.stringify(sandbox.McpSchema.toMcpJson(loaded.draft)), JSON.stringify(fromNode));

  backend.setItem(sandbox.McpStorage.STORAGE_KEY, '{');
  const broken = store.load();
  assert.equal(broken.ok, false);
  assert.equal(broken.warning, '本地草稿无法恢复');
  assert.equal(broken.draft.name, '');
});
