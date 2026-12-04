/* Mini runtime para estudio clericó: renderiza la plantilla con datos y la actualiza sin recargar. */
(function () {
  var ASSETS = window.__ASSETS || {};
  var BLOB = /\/_blob\/([0-9a-f]{32})/g;
  function asset(str) { return String(str).replace(BLOB, function (m, id) { return ASSETS[id] || m; }); }
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;

  function lookup(path, scope) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (path === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    if (/^'.*'$|^".*"$/.test(path)) return path.slice(1, -1);
    var parts = path.split('.');
    for (var i = scope.length - 1; i >= 0; i--) {
      if (scope[i] && Object.prototype.hasOwnProperty.call(scope[i], parts[0])) {
        var v = scope[i][parts[0]];
        for (var j = 1; j < parts.length; j++) v = v == null ? undefined : v[parts[j]];
        return v;
      }
    }
    return undefined;
  }
  function interp(str, scope) {
    return str.replace(HOLE, function (m, p) { var v = lookup(p, scope); return v == null ? '' : String(v); });
  }

  var refs = [];
  function build(src, scope, out) {
    for (var c = src.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { out.push(document.createTextNode(interp(c.nodeValue, scope))); continue; }
      if (c.nodeType !== 1) continue;
      var tag = c.localName;
      if (tag === 'sc-for') {
        var list = lookup((c.getAttribute('list') || '').replace(/[{}]/g, ''), scope) || [];
        var as = c.getAttribute('as') || 'item';
        for (var k = 0; k < list.length; k++) { var o = {}; o[as] = list[k]; o.$index = k; build(c, scope.concat([o]), out); }
        continue;
      }
      if (tag === 'sc-if') {
        if (lookup((c.getAttribute('value') || '').replace(/[{}]/g, ''), scope)) build(c, scope, out);
        continue;
      }
      var el = c.namespaceURI && c.namespaceURI !== 'http://www.w3.org/1999/xhtml'
        ? document.createElementNS(c.namespaceURI, c.tagName) : document.createElement(tag);
      el.__h = {};
      for (var a = 0; a < c.attributes.length; a++) {
        var at = c.attributes[a], name = at.name, val = at.value;
        if (name.indexOf('hint-') === 0) continue;
        var whole = val.match(WHOLE);
        if (/^on[a-z]+$/.test(name)) { if (whole) { var fn = lookup(whole[1], scope); if (typeof fn === 'function') el.__h[name.slice(2)] = fn; } continue; }
        if (name === 'ref') { if (whole) { var rf = lookup(whole[1], scope); if (typeof rf === 'function') refs.push([el, rf]); } continue; }
        var v = whole ? lookup(whole[1], scope) : interp(val, scope);
        if (v === false || v == null) continue;
        if (v === true) v = '';
        el.setAttribute(name, asset(v));
      }
      var kids = [];
      build(c, scope, kids);
      for (var q = 0; q < kids.length; q++) el.appendChild(kids[q]);
      out.push(el);
    }
    return out;
  }

  function bind(el) {
    if (!el.__h) return;
    Object.keys(el.__h).forEach(function (t) {
      el.__bound = el.__bound || {};
      if (!el.__bound[t]) { el.__bound[t] = true; el.addEventListener(t, function (e) { var f = el.__h && el.__h[t]; if (f) f(e); }); }
    });
  }
  function bindTree(el) { if (el.nodeType !== 1) return; bind(el); for (var c = el.firstElementChild; c; c = c.nextElementSibling) bindTree(c); }

  function same(a, b) { return a.nodeType === b.nodeType && (a.nodeType === 3 || (a.namespaceURI === b.namespaceURI && a.nodeName === b.nodeName)); }
  function patchChildren(live, next) {
    var i;
    for (i = 0; i < next.length; i++) {
      var o = live.childNodes[i], n = next[i];
      if (!o) { live.appendChild(n); bindTree(n); n.__live = n; continue; }
      if (!same(o, n)) { live.replaceChild(n, o); bindTree(n); n.__live = n; continue; }
      patchNode(o, n);
    }
    while (live.childNodes.length > next.length) live.removeChild(live.lastChild);
  }
  function patchNode(o, n) {
    n.__live = o;
    if (o.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
    var oa = o.attributes, i;
    for (i = oa.length - 1; i >= 0; i--) if (!n.hasAttribute(oa[i].name)) o.removeAttribute(oa[i].name);
    for (i = 0; i < n.attributes.length; i++) { var at = n.attributes[i]; if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value); }
    o.__h = n.__h; bind(o);
    var kids = []; while (n.firstChild) kids.push(n.removeChild(n.firstChild));
    patchChildren(o, kids);
  }

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (u) {
    var s = typeof u === 'function' ? u(this.state, this.props) : u;
    this.state = Object.assign({}, this.state, s);
    this.__schedule && this.__schedule();
  };
  DCLogic.prototype.forceUpdate = function () { this.__schedule && this.__schedule(); };
  window.DCLogic = DCLogic;

  window.mountDC = function (Component, tpl, root) {
    var c = new Component({});
    var queued = false;
    function render() {
      queued = false; refs = [];
      var vals = c.renderVals();
      var nodes = build(tpl.content, [vals], []);
      patchChildren(root, nodes);
      refs.forEach(function (r) { r[1](r[0].__live || r[0]); });
    }
    c.__schedule = function () { if (!queued) { queued = true; Promise.resolve().then(render); } };
    render();
    if (c.componentDidMount) c.componentDidMount();
  };
})();
