(function (root) {
  function filenameForTool(name) {
    var raw = String(name == null ? '' : name).trim();
    var cleaned = raw.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim();
    if (cleaned.toLowerCase().endsWith('.json')) cleaned = cleaned.slice(0, -5).trim();
    var base = cleaned || 'mcp-tool';
    if (base.length > 80) base = base.slice(0, 80).trim() || 'mcp-tool';
    return base + '.json';
  }

  function fallbackCopy(text, doc) {
    if (!doc || !doc.body || typeof doc.createElement !== 'function' || typeof doc.execCommand !== 'function') {
      return false;
    }
    var area = doc.createElement('textarea');
    area.value = text;
    if (area.setAttribute) area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    doc.body.appendChild(area);
    if (typeof area.select === 'function') area.select();
    var ok = false;
    try {
      ok = !!doc.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    if (typeof doc.body.removeChild === 'function') doc.body.removeChild(area);
    return ok;
  }

  function copyText(text, deps) {
    var doc = (deps && deps.document) || (typeof document !== 'undefined' ? document : null);
    var clipboard = deps && deps.clipboard;
    if (!clipboard && typeof navigator !== 'undefined') clipboard = navigator.clipboard;
    if (clipboard && typeof clipboard.writeText === 'function') {
      return Promise.resolve()
        .then(function () { return clipboard.writeText(text); })
        .then(function () { return true; })
        .catch(function () { return fallbackCopy(text, doc); });
    }
    return Promise.resolve(fallbackCopy(text, doc));
  }

  function downloadText(text, filename, deps) {
    var doc = (deps && deps.document) || document;
    var URLApi = (deps && deps.url) || URL;
    var BlobCtor = (deps && deps.Blob) || Blob;
    var blob = new BlobCtor([text], { type: 'application/json;charset=utf-8' });
    var href = URLApi.createObjectURL(blob);
    var link = doc.createElement('a');
    link.href = href;
    link.download = filename;
    doc.body.appendChild(link);
    link.click();
    if (typeof link.remove === 'function') link.remove();
    else if (typeof doc.body.removeChild === 'function') doc.body.removeChild(link);
    var revoke = function () {
      try { URLApi.revokeObjectURL(href); } catch (e) { /* 浏览器已经释放时忽略 */ }
    };
    if (typeof setTimeout === 'function') setTimeout(revoke, 1000);
    else revoke();
    return { filename: filename, mime: 'application/json;charset=utf-8', content: text };
  }

  var api = {
    filenameForTool: filenameForTool,
    copyText: copyText,
    downloadText: downloadText,
  };

  root.McpIO = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
