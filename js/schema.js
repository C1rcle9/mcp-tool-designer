(function (root) {
  var Model = root.McpModel;
  if (!Model) throw new Error('请先加载 model.js');

  var SCHEMA_RESERVED = { type: true, description: true, properties: true, required: true, items: true };
  var TOOL_RESERVED = { name: true, description: true, inputSchema: true };

  function fail(error) {
    return { ok: false, error: error };
  }

  function isPlainObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    var proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function cloneJson(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
  }

  function isStringArray(value) {
    if (!Array.isArray(value)) return false;
    for (var i = 0; i < value.length; i += 1) {
      if (typeof value[i] !== 'string') return false;
    }
    return true;
  }

  function applyExtra(target, extra, reserved) {
    if (!extra) return;
    var keys = Object.keys(extra);
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      if (reserved[key]) continue;
      target[key] = cloneJson(extra[key]);
    }
  }

  function takeExtra(source, reserved) {
    var extra = {};
    var keys = Object.keys(source);
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      if (reserved[key]) continue;
      extra[key] = cloneJson(source[key]);
    }
    return extra;
  }

  function parseImport(text) {
    if (typeof text !== 'string') return fail('JSON 无法解析');
    var source = text.replace(/^\uFEFF/, '').trim();
    if (!source) return fail('JSON 无法解析');
    var data;
    try {
      data = JSON.parse(source);
    } catch (e) {
      return fail('JSON 无法解析');
    }
    return buildDraft(data);
  }

  // inputSchema 上除 type、properties、required 以外的字段没有节点可挂。
  // ToolDraft.extra 只收工具根上的附加字段，ParamNode.extra 只收参数 schema 的附加字段。
  // 这些字段不视为格式错误，但当前模型无法在重新生成时放回 inputSchema。
  function buildDraft(data) {
    if (!isPlainObject(data)) return fail('不是单个 MCP 工具定义');
    if (Array.isArray(data.tools)) return fail('不是单个 MCP 工具定义：外面包了一层 tools 数组');
    if (typeof data.name !== 'string' || !isPlainObject(data.inputSchema)) {
      return fail('不是单个 MCP 工具定义');
    }
    if (data.description != null && typeof data.description !== 'string') {
      return fail('工具描述必须是字符串');
    }
    var inputSchema = data.inputSchema;
    if (inputSchema.type !== 'object') {
      return fail('不是单个 MCP 工具定义：inputSchema 必须是 type 为 object 的对象');
    }
    if (inputSchema.properties != null && !isPlainObject(inputSchema.properties)) {
      return fail('不是单个 MCP 工具定义');
    }
    if (inputSchema.required != null && !isStringArray(inputSchema.required)) {
      return fail('不是单个 MCP 工具定义');
    }

    var required = Object.create(null);
    var requiredList = inputSchema.required || [];
    for (var i = 0; i < requiredList.length; i += 1) required[requiredList[i]] = true;

    var parameters = [];
    var parsed = parseProperties(inputSchema.properties || {}, required, parameters);
    if (!parsed.ok) return parsed;

    var draft = {
      name: data.name,
      description: data.description == null ? '' : data.description,
      parameters: parameters,
      extra: takeExtra(data, TOOL_RESERVED),
    };
    if (!Model.isWellFormedDraft(draft)) return fail('不是单个 MCP 工具定义');
    return { ok: true, draft: draft };
  }

  function assignKey(target, key, value) {
    Object.defineProperty(target, key, {
      value: value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  function parseProperties(properties, requiredMap, into) {
    var names = Object.keys(properties);
    var seen = Object.create(null);
    for (var i = 0; i < names.length; i += 1) {
      var name = names[i];
      if (seen[name]) return fail('同一层参数名不能重复');
      seen[name] = true;
      var node = parseParam(name, properties[name], !!requiredMap[name], Model.ROLES.property, name);
      if (!node.ok) return node;
      into.push(node.node);
    }
    return { ok: true };
  }

  function parseParam(name, schema, required, role, label) {
    if (!isPlainObject(schema)) return fail('参数「' + label + '」的结构无法载入');
    if (typeof schema.type !== 'string' || Model.TYPES.indexOf(schema.type) < 0) {
      return fail('参数「' + label + '」没有可编辑的类型');
    }
    if (schema.description != null && typeof schema.description !== 'string') {
      return fail('参数「' + label + '」的说明必须是字符串');
    }
    if (schema.type !== 'object' && schema.properties != null) {
      return fail('参数「' + label + '」的 properties 格式不正确');
    }
    if (schema.type !== 'array' && schema.items != null) {
      return fail('参数「' + label + '」的 items 无法载入');
    }
    if (schema.type === 'object') {
      if (schema.properties != null && !isPlainObject(schema.properties)) {
        return fail('参数「' + label + '」的 properties 格式不正确');
      }
      if (schema.required != null && !isStringArray(schema.required)) {
        return fail('参数「' + label + '」的 required 格式不正确');
      }
    }

    var node = {
      id: Model.createId(),
      name: role === Model.ROLES.items ? '' : name,
      type: schema.type,
      description: schema.description == null ? '' : schema.description,
      required: role === Model.ROLES.items ? false : required,
      role: role,
      children: [],
      extra: takeExtra(schema, SCHEMA_RESERVED),
    };

    if (schema.type === 'object') {
      var childRequired = Object.create(null);
      var requiredNames = schema.required || [];
      for (var i = 0; i < requiredNames.length; i += 1) childRequired[requiredNames[i]] = true;
      var parsed = parseProperties(schema.properties || {}, childRequired, node.children);
      if (!parsed.ok) return parsed;
    } else if (schema.type === 'array') {
      if (!isPlainObject(schema.items)) {
        return fail('参数「' + label + '」是 array，但缺少可编辑的 items');
      }
      var items = parseParam('', schema.items, false, Model.ROLES.items, label + '.items');
      if (!items.ok) return items;
      node.children = [items.node];
    }

    return { ok: true, node: node };
  }

  function applyImport(current, text) {
    var parsed = parseImport(text);
    if (!parsed.ok) return { ok: false, error: parsed.error, draft: current };
    return { ok: true, draft: parsed.draft };
  }

  function toMcpJson(draft) {
    if (Model.hasDuplicateNames(draft)) throw new Error('同一层参数名不能重复');
    if (!Model.isWellFormedDraft(draft)) throw new Error('当前表单无法生成工具定义');
    var inputSchema = schemaFromProperties(draft.parameters);
    inputSchema.type = 'object';
    var ordered = { type: inputSchema.type, properties: inputSchema.properties };
    if (inputSchema.required) ordered.required = inputSchema.required;
    var tool = {
      name: draft.name,
      description: draft.description,
      inputSchema: ordered,
    };
    applyExtra(tool, draft.extra, TOOL_RESERVED);
    return tool;
  }

  function schemaFromProperties(nodes) {
    var properties = {};
    var required = [];
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      assignKey(properties, node.name, schemaFromNode(node));
      if (node.required) required.push(node.name);
    }
    var schema = { properties: properties };
    if (required.length) schema.required = required;
    return schema;
  }

  function schemaFromNode(node) {
    var schema = {
      type: node.type,
      description: node.description,
    };
    if (node.type === 'object') {
      var nested = schemaFromProperties(node.children);
      schema.properties = nested.properties;
      if (nested.required) schema.required = nested.required;
    } else if (node.type === 'array') {
      schema.items = schemaFromNode(node.children[0]);
    }
    applyExtra(schema, node.extra, SCHEMA_RESERVED);
    return schema;
  }

  function toPrettyJson(draft) {
    return JSON.stringify(toMcpJson(draft), null, 2) + '\n';
  }

  var api = {
    parseImport: parseImport,
    applyImport: applyImport,
    toMcpJson: toMcpJson,
    toPrettyJson: toPrettyJson,
  };

  root.McpSchema = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
