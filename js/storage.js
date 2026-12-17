(function (root) {
  var Model = root.McpModel;
  if (!Model) throw new Error('请先加载 model.js');

  var STORAGE_KEY = 'mcp-tool-definition-builder.draft';

  function createStore(backend) {
    if (!backend || typeof backend.getItem !== 'function' || typeof backend.setItem !== 'function') {
      throw new Error('缺少本地存储');
    }
    return {
      key: STORAGE_KEY,
      save: function (draft) {
        backend.setItem(STORAGE_KEY, JSON.stringify(draft));
      },
      load: function () {
        var raw = backend.getItem(STORAGE_KEY);
        if (raw == null) {
          return { ok: true, draft: Model.createBlankDraft(), warning: '' };
        }
        try {
          var data = JSON.parse(raw);
          if (!Model.isWellFormedDraft(data)) {
            return { ok: false, draft: Model.createBlankDraft(), warning: '本地草稿无法恢复' };
          }
          return { ok: true, draft: data, warning: '' };
        } catch (e) {
          return { ok: false, draft: Model.createBlankDraft(), warning: '本地草稿无法恢复' };
        }
      },
    };
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    createStore: createStore,
  };

  root.McpStorage = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
