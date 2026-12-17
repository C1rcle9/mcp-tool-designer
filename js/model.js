(function (root) {
  var TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'];
  var ROLES = { property: 'property', items: 'items' };
  var PARAM_KEYS = ['id', 'name', 'type', 'description', 'required', 'role', 'children', 'extra'];
  var DRAFT_KEYS = ['name', 'description', 'parameters', 'extra'];
  var seq = 0;

  function createId() {
    seq += 1;
    return 'p_' + Date.now().toString(36) + '_' + seq.toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  }

  function isPlainObject(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    var proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  function createBlankDraft() {
    return {
      name: '',
      description: '',
      parameters: [],
      extra: {},
    };
  }

  function createItemsNode() {
    return {
      id: createId(),
      name: '',
      type: 'string',
      description: '',
      required: false,
      role: ROLES.items,
      children: [],
      extra: {},
    };
  }

  function nextPropertyName(siblings) {
    var used = Object.create(null);
    for (var i = 0; i < siblings.length; i += 1) {
      if (siblings[i].role === ROLES.property) used[siblings[i].name] = true;
    }
    if (!used.param) return 'param';
    var n = 2;
    while (used['param' + n]) n += 1;
    return 'param' + n;
  }

  function locate(draft, id) {
    var found = null;
    function walk(list) {
      for (var i = 0; i < list.length; i += 1) {
        var node = list[i];
        if (node && node.id === id) {
          found = { node: node, siblings: list };
          return;
        }
        if (node && Array.isArray(node.children)) walk(node.children);
        if (found) return;
      }
    }
    if (draft && Array.isArray(draft.parameters)) walk(draft.parameters);
    return found;
  }

  function findParam(draft, id) {
    var loc = locate(draft, id);
    return loc ? loc.node : null;
  }

  function addProperty(draft, parentId) {
    var siblings;
    if (parentId == null) {
      siblings = draft.parameters;
    } else {
      var parent = findParam(draft, parentId);
      if (!parent || parent.type !== 'object') return null;
      siblings = parent.children;
    }
    var node = {
      id: createId(),
      name: nextPropertyName(siblings),
      type: 'string',
      description: '',
      required: false,
      role: ROLES.property,
      children: [],
      extra: {},
    };
    siblings.push(node);
    return node;
  }

  function removeParam(draft, id) {
    var loc = locate(draft, id);
    if (!loc || loc.node.role === ROLES.items) return false;
    var index = loc.siblings.indexOf(loc.node);
    if (index < 0) return false;
    loc.siblings.splice(index, 1);
    return true;
  }

  function setType(node, type) {
    if (!node || TYPES.indexOf(type) < 0) return false;
    if (node.type === type) return true;
    node.type = type;
    if (type === 'array') node.children = [createItemsNode()];
    else node.children = [];
    return true;
  }

  function isSiblingNameTaken(draft, id, name) {
    var loc = locate(draft, id);
    if (!loc || loc.node.role !== ROLES.property) return false;
    for (var i = 0; i < loc.siblings.length; i += 1) {
      var other = loc.siblings[i];
      if (other !== loc.node && other.role === ROLES.property && other.name === name) return true;
    }
    return false;
  }

  function renameParam(draft, id, name) {
    var loc = locate(draft, id);
    if (!loc || loc.node.role !== ROLES.property) {
      return { ok: false, error: '找不到参数' };
    }
    if (typeof name !== 'string') {
      return { ok: false, error: '参数名不正确' };
    }
    if (isSiblingNameTaken(draft, id, name)) {
      return { ok: false, error: '同一层参数名不能重复' };
    }
    loc.node.name = name;
    return { ok: true };
  }

  function hasDuplicateNames(draft) {
    if (!draft || !Array.isArray(draft.parameters)) return false;
    return listHasDuplicate(draft.parameters);
  }

  function listHasDuplicate(list) {
    var names = Object.create(null);
    for (var i = 0; i < list.length; i += 1) {
      var node = list[i];
      if (!node || typeof node !== 'object') continue;
      if (node.role === ROLES.property) {
        if (names[node.name]) return true;
        names[node.name] = true;
      }
      if (Array.isArray(node.children) && listHasDuplicate(node.children)) return true;
    }
    return false;
  }

  function sameKeys(value, expected) {
    var keys = Object.keys(value);
    if (keys.length !== expected.length) return false;
    var seen = {};
    for (var i = 0; i < keys.length; i += 1) seen[keys[i]] = true;
    for (var j = 0; j < expected.length; j += 1) {
      if (!seen[expected[j]]) return false;
    }
    return true;
  }

  function isWellFormedDraft(draft) {
    if (!isPlainObject(draft) || !sameKeys(draft, DRAFT_KEYS)) return false;
    if (typeof draft.name !== 'string' || typeof draft.description !== 'string') return false;
    if (!isPlainObject(draft.extra) || !Array.isArray(draft.parameters)) return false;
    var ids = Object.create(null);
    return isPropertyList(draft.parameters, ids);
  }

  function isPropertyList(list, ids) {
    if (!Array.isArray(list)) return false;
    var names = Object.create(null);
    for (var i = 0; i < list.length; i += 1) {
      if (!isParamNode(list[i], ROLES.property, ids)) return false;
      if (names[list[i].name]) return false;
      names[list[i].name] = true;
    }
    return true;
  }

  function isParamNode(node, role, ids) {
    if (!isPlainObject(node) || !sameKeys(node, PARAM_KEYS)) return false;
    if (typeof node.id !== 'string' || node.id === '') return false;
    if (ids[node.id]) return false;
    ids[node.id] = true;
    if (typeof node.name !== 'string' || typeof node.description !== 'string') return false;
    if (typeof node.required !== 'boolean' || node.role !== role) return false;
    if (TYPES.indexOf(node.type) < 0 || !isPlainObject(node.extra) || !Array.isArray(node.children)) return false;
    if (role === ROLES.items && (node.name !== '' || node.required !== false)) return false;
    if (node.type === 'object') return isPropertyList(node.children, ids);
    if (node.type === 'array') {
      return node.children.length === 1 && isParamNode(node.children[0], ROLES.items, ids);
    }
    return node.children.length === 0;
  }

  var api = {
    TYPES: TYPES,
    ROLES: ROLES,
    createId: createId,
    createBlankDraft: createBlankDraft,
    addProperty: addProperty,
    removeParam: removeParam,
    setType: setType,
    findParam: findParam,
    isSiblingNameTaken: isSiblingNameTaken,
    renameParam: renameParam,
    hasDuplicateNames: hasDuplicateNames,
    isWellFormedDraft: isWellFormedDraft,
  };

  root.McpModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
