// Run with: node tests/check.mjs
// Downloads the pinned libraries named in index.html, so it needs a network connection.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = html.match(/<script>\n        \/\/ localStorage can throw([\s\S]*?)<\/script>/)[0].replace(/^<script>|<\/script>$/g, '');
new Function(script); // Syntax check only.

// Every id the script looks up exists exactly once.
const markup = html.slice(html.indexOf('<body>'), html.indexOf(script));
const ids = [...html.slice(0, html.indexOf(script)).matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, 'duplicate id');
for (const [, id] of script.matchAll(/(?:byId|getElementById)\('([^']+)'\)/g)) assert.ok(ids.includes(id), `missing #${id}`);
assert.ok(!/\son\w+="/.test(markup), 'inline event handler');

// Every CDN file is pinned and matches its integrity hash.
const files = [...html.matchAll(/<(?:script|link)[^>]*(?:src|href)="(https:\/\/[^"]+)"[^>]*>/g)]
    .filter(([tag]) => /<script|rel="stylesheet"/.test(tag))
    .map(([tag, url]) => ({ url, integrity: /integrity="([^"]+)"/.exec(tag)?.[1] }));
assert.ok(files.length >= 9);
const sources = {};
await Promise.all(files.map(async ({ url, integrity }) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    assert.ok(response.ok, `${response.status} ${url}`);
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(`sha384-${createHash('sha384').update(body).digest('base64')}`, integrity, url);
    sources[url] = body.toString();
}));

// Run the rendering code of the page with the real libraries.
const context = vm.createContext({});
for (const name of ['marked.min.js', 'marked-gfm-heading-id', 'marked-footnote']) {
    vm.runInContext(sources[files.find((file) => file.url.includes(name)).url], context);
}
const core = script.slice(script.indexOf('// <markdown-core>'), script.indexOf('// </markdown-core>'));
const app = vm.runInContext(`(() => {
    ${core}
    configureMarked(marked, markedGfmHeadingId, markedFootnote);
    return { parse: (text, breaks = true) => parseMarkdown(marked, text, breaks), isSaveConflict, toggleMarkAt, indentLines };
})()`, context);
const render = (text, breaks) => app.parse(text, breaks).html;

// Line breaks
assert.match(render('첫 줄\n둘째 줄'), /첫 줄<br>둘째 줄/);
assert.doesNotMatch(render('첫 줄\n둘째 줄', false), /<br>/);
assert.match(render('첫 줄  \n둘째 줄', false), /<br>/);

// Front matter
const post = '---\ntitle: "글 <제목>"\ntags:\n  - a\n  - b\n---\n\n# 본문\n';
assert.match(render(post), /^<table class="front-matter"><tbody><tr><th scope="row">title<\/th><td>글 &lt;제목&gt;<\/td><\/tr><tr><th scope="row">tags<\/th><td>a, b<\/td>/);
assert.match(render(post), /<h1 id="본문">본문<\/h1>/);
for (const text of ['---\n\n본문\n\n---\n', '본문\n\n---\ntitle: x\n---\n', '---\n그냥 글\n---\n', '> ---\n> title: x\n> ---\n']) {
    assert.doesNotMatch(render(text), /front-matter/, text);
}
assert.match(render('---\ntitle: a\n---\n'), /front-matter/);

// The tokens cover the whole source, which scroll sync depends on.
for (const text of [post, '# 제목\n\n- a\n  - b\n\n| x |\n|---|\n| 1 |\n\n$$\nx^2\n$$\n\n끝']) {
    assert.equal(app.parse(text).tokens.filter((token) => token.type !== 'footnotes').map((token) => token.raw).join(''), text);
}

// Existing syntax
assert.match(render('$x_1$'), /data-math="x_1"/);
assert.match(render('`$x$`'), /<code>\$x\$<\/code>/);
assert.match(render('글[^1]\n\n[^1]: 각주'), /footnote/);
assert.match(render('- [x] 완료'), /type="checkbox"/);
assert.match(render('~~취소~~'), /<del>취소<\/del>/);

// Bold and italic switch on and off
const toggle = (marked, mark) => {
    const start = marked.indexOf('[');
    const end = marked.indexOf(']') - 1;
    const value = marked.replace(/[[\]]/g, '');
    const edit = app.toggleMarkAt(value, start, end, mark);
    const next = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
    return `${next.slice(0, edit.selectionStart)}[${next.slice(edit.selectionStart, edit.selectionEnd)}]${next.slice(edit.selectionEnd)}`;
};
for (const [before, mark, after] of [
    ['가 [굵게] 나', '**', '가 **[굵게]** 나'], ['가 **[굵게]** 나', '**', '가 [굵게] 나'], ['가 [**굵게**] 나', '**', '가 [굵게] 나'],
    ['**[굵게]**', '*', '***[굵게]***'], ['***[굵게]***', '*', '**[굵게]**'], ['***[굵게]***', '**', '*[굵게]*'],
    ['*[기울임]*', '*', '[기울임]'], ['*[기울임]*', '**', '***[기울임]***'], ['가 [굵게 ]나', '**', '가 **[굵게]** 나'],
    ['[]', '**', '**[]**'], ['**[]**', '**', '[]']
]) assert.equal(toggle(before, mark), after, `${before} ${mark}`);

// Indenting
assert.equal(app.indentLines('a\nb', 0, 3, false).text, '    a\n    b');
assert.equal(app.indentLines('    a\n\tb', 0, 7, true).text, 'a\nb');

// Saving never replaces text this tab has not seen.
assert.equal(app.isSaveConflict(null, null, '새 글'), false);
assert.equal(app.isSaveConflict('이전', '이전', '새 글'), false);
assert.equal(app.isSaveConflict('다른 탭', '이전', '새 글'), true);
assert.equal(app.isSaveConflict('새 글', '이전', '새 글'), false);
assert.equal(app.isSaveConflict('다른 탭', null, '새 글'), true);

console.log('All checks passed.');
