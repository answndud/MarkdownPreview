# 📝 Markdown Preview 기술 문서

> Marked.js와 Highlight.js를 활용한 실시간 마크다운 미리보기 구현

## 📋 목차

1. [프로젝트 개요](#프로젝트-개요)
2. [Marked.js 마크다운 파싱](#markedjs-마크다운-파싱)
3. [Highlight.js 코드 하이라이팅](#highlightjs-코드-하이라이팅)
4. [GitHub Flavored Markdown](#github-flavored-markdown)
5. [실시간 미리보기](#실시간-미리보기)
6. [파일 다운로드 구현](#파일-다운로드-구현)
7. [화면 동일 PDF 저장](#화면-동일-pdf-저장)
8. [LocalStorage 활용](#localstorage-활용)
9. [UI/UX 구현](#uiux-구현)

---

## 프로젝트 개요

### 아키텍처

```
┌─────────────────────────────────────────────────────────────┐
│                    Markdown Preview                          │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│   ┌─────────────────┐        ┌─────────────────┐            │
│   │   📝 Editor     │        │   👁️ Preview    │            │
│   │   (textarea)    │  ───▶  │   (rendered)    │            │
│   │                 │        │                 │            │
│   │   Markdown      │        │   HTML          │            │
│   └─────────────────┘        └─────────────────┘            │
│            │                          │                      │
│            ▼                          ▼                      │
│   ┌─────────────────┐        ┌─────────────────┐            │
│   │   Marked.js     │  ───▶  │   DOMPurify     │            │
│   │   (Parser)      │        │   (Sanitize)    │            │
│   └─────────────────┘        └────────┬────────┘            │
│                                       ▼                      │
│                     KaTeX (수식) · Highlight.js (코드)        │
│                                                              │
│   ┌─────────────────────────────────────────────┐           │
│   │              LocalStorage                    │           │
│   │   (content, theme persistence)               │           │
│   └─────────────────────────────────────────────┘           │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

### 사용된 라이브러리

| 라이브러리 | 버전 | 용도 | CDN |
|-----------|------|------|-----|
| **Marked.js** | 12.0.0 | Markdown → HTML 변환 | cdnjs |
| **marked-gfm-heading-id** | 3.2.0 | 제목 ID | jsDelivr |
| **marked-footnote** | 1.2.4 | 각주 | jsDelivr |
| **DOMPurify** | 3.2.6 | 렌더링된 HTML 정리 (XSS 방지) | cdnjs |
| **Highlight.js** | 11.9.0 | 코드 문법 하이라이팅 | cdnjs |
| **KaTeX** | 0.16.22 | LaTeX 수식 | jsDelivr |
| **html2canvas** | 1.4.1 | PDF용 캡처 | cdnjs |
| **jsPDF** | 2.5.1 | PDF 생성 | cdnjs |

모든 CDN 스크립트와 스타일시트(Google Fonts 제외)는 버전을 고정하고 `integrity`(SHA-384) + `crossorigin="anonymous"`로 무결성을 검증합니다. 버전을 올릴 때는 해시도 함께 갱신해야 합니다.

```html
<script src="https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.0/marked.min.js"
        integrity="sha384-..." crossorigin="anonymous"></script>
```

### 라이브러리 로딩 실패

스크립트마다 `typeof`로 존재 여부를 확인합니다. Marked나 DOMPurify가 없으면 HTML을 만들지 않고 미리보기에 안내 문구와 원문(`textContent`)을 표시합니다. Highlight.js·KaTeX·확장 플러그인이 없으면 해당 기능만 건너뜁니다(수식은 TeX 원문 표시). 어느 경우든 편집과 자동 저장은 계속 동작하며, 누락된 라이브러리 이름을 토스트로 알립니다.

---

## Marked.js 마크다운 파싱

### Marked.js란?

**Marked.js**는 JavaScript로 작성된 빠른 마크다운 파서입니다.

- ⚡ **빠름**: C로 작성된 파서와 비슷한 속도
- 📦 **경량**: 압축 시 ~35KB
- 🌐 **표준 준수**: CommonMark 명세 지원
- 🐙 **GFM 지원**: GitHub Flavored Markdown

### 기본 사용법

```javascript
// 마크다운 → HTML 변환
const markdown = '# Hello World';
const html = marked.parse(markdown);
// 결과: '<h1>Hello World</h1>'
```

### 옵션 설정

```javascript
marked.use({
    gfm: true,        // GitHub Flavored Markdown 활성화
    breaks: true,     // 줄바꿈을 <br>로 변환
    extensions: mathExtensions   // $...$, $$...$$ 수식 토큰
});
marked.use(markedGfmHeadingId.gfmHeadingId(), markedFootnote());
```

Marked v12에는 `highlight` 옵션이 없으므로, 코드 하이라이팅은 렌더링 후 DOM에서 처리합니다(아래 참고).

### 파싱 과정

```
Markdown 입력
    │
    ▼
┌─────────────────┐
│    Lexer        │  ← 토큰화 (Tokenization)
│   (토큰 생성)    │
└────────┬────────┘
         │
    Token Array
    [heading, paragraph, code, ...]
         │
         ▼
┌─────────────────┐
│    Parser       │  ← 토큰 → AST 변환
│   (구문 분석)    │
└────────┬────────┘
         │
    AST (추상 구문 트리)
         │
         ▼
┌─────────────────┐
│   Renderer      │  ← AST → HTML 변환
│   (HTML 생성)    │
└────────┬────────┘
         │
         ▼
    HTML 출력
```

### 렌더링 후 DOM 후처리

커스텀 렌더러 대신, 정리(sanitize)된 DOM을 후처리합니다:

```javascript
// 체크박스가 있는 목록 항목에 클래스 추가 (marked v12는 자동으로 붙이지 않음)
preview.querySelectorAll('li input[type="checkbox"]').forEach(checkbox => {
    checkbox.closest('li').classList.add('task-list-item');
});
```

같은 단계에서 표를 가로 스크롤 영역으로 감싸고, `> [!NOTE]` 형태의 인용문을 알림 블록으로 바꿉니다.

같은 단계에서 각 블록에 `data-src-start`/`data-src-end`(편집기 글자 위치)를 붙입니다. `marked.use({ hooks: { processAllTokens } })`로 마지막 파싱의 최상위 토큰을 받아, 토큰의 `raw` 길이를 차례로 더해 위치를 구하고 렌더링된 최상위 요소와 1:1로 짝짓습니다(`space`·`footnote`는 요소 없음, `html`은 정리 후 요소 수만큼). 목록 항목은 목록 범위 안에서 항목 `raw`를 찾아 붙입니다. 개수가 맞지 않으면 아무 블록에도 붙이지 않습니다. 이 위치로 편집기 커서가 있는 블록을 미리보기에 표시(`.editor-current`)하고, 미리보기 더블클릭 시 편집기 커서를 원문으로 옮깁니다. 표시용 클래스와 위치 속성은 HTML·PDF 내보내기에서 지웁니다.

스크롤 동기화도 이 위치를 씁니다. 위치가 붙은 블록마다 편집기에서의 높이(편집기와 같은 폭·글꼴로 줄바꿈하는 숨은 복사본에 표시를 넣어 한 번에 잼, 텍스트·폭·글꼴이 바뀔 때만 다시 잼)와 미리보기에서의 높이를 짝지어 기준점으로 삼고, 화면 맨 위가 두 기준점 사이 어디쯤인지 비율로 옮깁니다. 마지막 한 화면 안에서는 두 창이 함께 끝에 닿도록 끝 쪽으로 서서히 맞춥니다. 렌더링 대기 중이거나 위치 정보가 없으면 전체 스크롤 비율로 맞춥니다.

### HTML 정리 (DOMPurify)

마크다운에는 원시 HTML을 쓸 수 있고 내용이 LocalStorage에서 다시 로드되므로, `marked.parse()` 결과는 항상 DOMPurify를 거친 뒤에만 페이지에 들어갑니다.

```javascript
const PURIFY_CONFIG = { SANITIZE_DOM: false, FORBID_TAGS: ['form'], FORBID_ATTR: ['name', 'formaction'] };
preview.innerHTML = DOMPurify.sanitize(marked.parse(markdown), PURIFY_CONFIG);
renderMathPlaceholders(preview);   // KaTeX
// 이후 hljs.highlightElement(), 표/알림/체크박스 후처리
```

- `<script>`, `on*` 이벤트 속성, `javascript:` URL, `<iframe>`, `<form>`은 제거됩니다.
- `SANITIZE_DOM: false`로 `links`, `title` 같은 제목 ID를 유지하고, 대신 문서 객체 덮어쓰기(DOM clobbering)에 쓰이는 `name` 속성을 제거합니다.
- `afterSanitizeAttributes` 훅이 다른 출처로 가는 `http(s)` 링크에 `target="_blank" rel="noopener noreferrer"`를 붙입니다.
- 수식은 Marked 단계에서 TeX 원문을 담은 자리표시자(`data-math`)로만 출력하고, 정리 후 KaTeX(`trust: false`)가 렌더링합니다. 따라서 KaTeX의 MathML/SVG를 DOMPurify 허용 목록에 넣을 필요가 없습니다.
- HTML 저장과 PDF 저장은 이미 정리된 미리보기 DOM을 복제해 사용합니다.

---

## Highlight.js 코드 하이라이팅

### 작동 원리

Highlight.js는 코드를 분석하여 **토큰별로 `<span>` 태그**를 추가합니다:

```javascript
// 입력
function hello() {
    return "world";
}

// 출력 (하이라이팅된 HTML)
<span class="hljs-keyword">function</span> 
<span class="hljs-title">hello</span>() {
    <span class="hljs-keyword">return</span> 
    <span class="hljs-string">"world"</span>;
}
```

### 렌더링 후 하이라이팅

정리된 미리보기 DOM의 코드 블록을 `hljs.highlightElement()`로 하이라이팅합니다. 언어가 지정되지 않은 블록은 Highlight.js가 자동 감지합니다. Highlight.js를 불러오지 못했으면 이 단계를 건너뜁니다.

```javascript
if (typeof hljs !== 'undefined') {
    preview.querySelectorAll('pre code').forEach(block => {
        hljs.highlightElement(block);
    });
}
```

### 테마 전환

Highlight.js는 **CSS 파일로 테마**를 제공합니다. 다크/라이트 모드 전환 시:

```html
<!-- 두 테마를 모두 로드하고, disabled 속성으로 전환 -->
<link rel="stylesheet" href=".../github.min.css" id="hljs-theme-light">
<link rel="stylesheet" href=".../github-dark.min.css" id="hljs-theme-dark" disabled>
```

```javascript
function setTheme(theme) {
    const hljsDark = document.getElementById('hljs-theme-dark');
    const hljsLight = document.getElementById('hljs-theme-light');
    
    if (theme === 'dark') {
        hljsDark.disabled = false;
        hljsLight.disabled = true;
    } else {
        hljsDark.disabled = true;
        hljsLight.disabled = false;
    }
}
```

### 지원 언어

Highlight.js는 **190개 이상의 언어**를 지원합니다:

| 카테고리 | 언어 |
|---------|------|
| 웹 | JavaScript, TypeScript, HTML, CSS, JSON |
| 백엔드 | Python, Java, Go, Rust, Ruby, PHP |
| 시스템 | C, C++, Rust, Assembly |
| 쉘 | Bash, PowerShell, Zsh |
| 데이터 | SQL, YAML, XML, Markdown |
| 기타 | Dockerfile, Makefile, Nginx |

---

## GitHub Flavored Markdown

### GFM이란?

**GitHub Flavored Markdown (GFM)**은 GitHub이 확장한 마크다운 명세입니다.

### 표준 마크다운 vs GFM

| 기능 | 표준 Markdown | GFM |
|------|--------------|-----|
| 테이블 | ❌ | ✅ |
| 체크박스 | ❌ | ✅ |
| 취소선 | ❌ | ✅ `~~text~~` |
| 자동 링크 | ❌ | ✅ |
| 코드 블록 (펜스) | 일부 | ✅ ` ``` ` |
| 이모지 | ❌ | ✅ `:emoji:` |

### 테이블 문법

```markdown
| 왼쪽 | 가운데 | 오른쪽 |
|:-----|:------:|-------:|
| L    |   C    |      R |
```

**정렬 규칙**:
- `:---` 왼쪽 정렬
- `:---:` 가운데 정렬
- `---:` 오른쪽 정렬

### 체크박스 (Task List)

```markdown
- [x] 완료된 항목
- [ ] 미완료 항목
```

**렌더링 결과** (`task-list-item` 클래스는 후처리에서 추가):
```html
<ul>
  <li class="task-list-item">
    <input checked="" disabled="" type="checkbox"> 완료된 항목
  </li>
  <li class="task-list-item">
    <input disabled="" type="checkbox"> 미완료 항목
  </li>
</ul>
```

### 취소선

```markdown
~~취소된 텍스트~~
```

→ `<del>취소된 텍스트</del>`

### GFM 활성화

```javascript
marked.use({
    gfm: true,     // GFM 활성화
    breaks: true   // 줄바꿈을 <br>로 (GFM 스타일)
});
```

---

## 실시간 미리보기

### 이벤트 기반 업데이트 (디바운스)

```javascript
function updatePreview() {
    clearTimeout(previewTimer);
    const markdown = editor.value;
    renderPreviewHtml(markdown);          // marked → DOMPurify → KaTeX
    // ... Highlight.js, 표/알림/체크박스 후처리, 코드 복사 버튼
    storageSet('markdown-content', markdown);   // 자동 저장 (실패 시 1회 알림)
}

// 입력할 때마다 렌더링하지 않고, 입력이 120ms 멈추면 한 번 렌더링·저장
function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 120);
}
editor.addEventListener('input', schedulePreview);

// 페이지를 떠날 때 대기 중인 저장을 즉시 실행
window.addEventListener('pagehide', () => { if (previewTimer) updatePreview(); });
```

Marked 파싱, KaTeX, Highlight.js 자동 감지, LocalStorage 쓰기를 키 입력마다 반복하지 않도록 디바운스합니다. 템플릿 적용, 지우기, 단축키처럼 한 번에 바뀌는 경우에는 `updatePreview()`를 바로 호출합니다.

### 왜 `input` 이벤트인가?

| 이벤트 | 발생 시점 | 적합성 |
|--------|----------|--------|
| `keydown` | 키 누를 때 | ❌ 값 변경 전 |
| `keyup` | 키 뗄 때 | △ 복붙 미감지 |
| `change` | 포커스 잃을 때 | ❌ 실시간 아님 |
| **`input`** | **값 변경 시** | ✅ **모든 변경 감지** |

`input` 이벤트는 키보드 입력, 복사/붙여넣기, 드래그앤드롭 등
**모든 값 변경**을 감지합니다.

### 되돌리기 가능한 텍스트 교체

`editor.value = ...`로 값을 바꾸면 브라우저의 실행 취소 기록이 사라집니다. 템플릿 적용, 지우기, 파일 열기, `Tab`/`Ctrl+B` 같은 편집은 범위를 선택한 뒤 `document.execCommand('insertText')`로 교체해 `Ctrl+Z`로 되돌릴 수 있게 합니다. 지원하지 않는 브라우저에서는 값을 직접 설정합니다.

```javascript
function replaceRange(from, to, text) {
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(from, to);
    const expected = editor.value.slice(0, from) + text + editor.value.slice(to);
    let inserted = false;
    try {
        inserted = text ? document.execCommand('insertText', false, text)
                        : (from === to || document.execCommand('delete'));
    } catch (e) {}
    if (!inserted || editor.value !== expected) {
        editor.value = expected;   // fallback: undo 기록 없음
    }
}
```

문서 전체를 바꾸는 동작(템플릿, 지우기, 파일 드롭)은 확인 없이 바로 실행됩니다.

### Tab 키 지원

- `Tab`: 선택이 없으면 커서 위치에 공백 4칸, 선택이 있으면 선택한 모든 줄(빈 줄 제외)을 들여쓰기
- `Shift+Tab`: 현재 줄 또는 선택한 줄에서 앞 공백 최대 4칸(또는 탭 1개)을 제거
- IME 조합 중(`e.isComposing` 또는 `keyCode === 229`)에는 처리하지 않음
- `Esc`를 누른 뒤 `Tab`을 누르면 기본 포커스 이동을 허용해 키보드 트랩을 피함

줄 단위 계산은 순수 함수 `indentLines(value, start, end, outdent)`가 맡고, 결과 텍스트를 `replaceRange()`로 적용한 뒤 선택 범위를 복원합니다.

---

## 파일 다운로드 구현

### Blob API

**Blob (Binary Large Object)**은 파일과 같은 불변 원시 데이터를 나타냅니다.

```javascript
// 텍스트로 Blob 생성
const blob = new Blob(
    [editor.value],           // 데이터 배열
    { type: 'text/markdown' } // MIME 타입
);
```

### 다운로드 트리거

```javascript
document.getElementById('download-md').addEventListener('click', () => {
    // 1. Blob 생성
    const blob = new Blob([editor.value], { type: 'text/markdown' });
    
    // 2. Blob URL 생성
    const url = URL.createObjectURL(blob);
    
    // 3. 임시 링크 생성
    const a = document.createElement('a');
    a.href = url;
    a.download = 'document.md';  // 다운로드 파일명
    
    // 4. 프로그래밍 방식으로 클릭
    a.click();
    
    // 5. 메모리 정리 (다운로드가 시작될 시간을 준 뒤 해제)
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    
    showToast('다운로드 완료!');
});
```

### 단계별 설명

```
1. Blob 생성
   ┌─────────────────┐
   │ "# Hello World" │ → Blob 객체
   └─────────────────┘

2. Blob URL 생성
   blob:http://localhost/abc-123-def

3. 임시 <a> 태그 생성
   <a href="blob:..." download="document.md">

4. 프로그래밍 클릭
   → 브라우저 다운로드 시작

5. URL 해제 (1초 뒤)
   → 메모리 누수 방지
```

### MIME 타입

| 파일 형식 | MIME 타입 |
|----------|----------|
| Markdown | `text/markdown` |
| HTML | `text/html` |
| Plain Text | `text/plain` |
| JSON | `application/json` |

---

## 화면 동일 PDF 저장

PDF 버튼은 브라우저 인쇄 기능을 호출하지 않습니다. 정리된 미리보기 DOM을 복제해 폭 700px의 PDF 전용 컨테이너(`.pdf-x`)에 넣고, 이 컨테이너만 `html2canvas`로 캡처합니다. 화면 스타일을 그대로 쓰지 않고 PDF 전용 스타일(14px 본문, 행간 1.65, GitHub 계열 색상)을 적용하며, 현재 라이트/다크 테마에 맞는 색만 고릅니다. 전체화면 읽기 모드의 글자 크기·폭·행간 설정은 반영되지 않습니다.

`html { zoom: 0.9 }`가 캡처 크기를 바꾸지 않도록 캡처하는 동안 `zoom`을 1로 바꿉니다. 페이지 나눔 위치를 정하기 위한 블록 위치(`getBoundingClientRect`)도 **zoom을 되돌리기 전에** 측정해 캔버스 좌표와 어긋나지 않게 합니다. 블록 경계에서 A4 페이지를 나누므로 문단·코드 블록·표·이미지가 가능하면 잘리지 않으며, 한 페이지보다 긴 블록만 나뉩니다. `document.fonts.ready`와 이미지 로딩을 기다린 뒤 캡처합니다.

이 방식은 텍스트를 PDF의 선택 가능한 텍스트 레이어로 변환하지 않고 이미지로 보존합니다.

## LocalStorage 활용

### 자동 저장

모든 입력은 렌더링 후 **LocalStorage에 자동 저장**됩니다. 비공개 모드나 저장 공간 부족에서는 `localStorage`가 예외를 던질 수 있으므로 모든 접근을 감쌉니다:

```javascript
function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
}
```

저장에 실패하면 토스트로 한 번 알리고, 다음에 저장이 성공할 때까지 반복해서 알리지 않습니다.

모든 탭이 문서 하나를 공유하므로, 저장하기 전에 저장소의 글이 이 탭이 마지막으로 읽거나 쓴 글(`knownContent`)과 같은지 확인합니다. 다르면 다른 탭이 바꾼 것이므로 자동 저장을 멈추고, 이 탭의 글과 다른 탭의 글 중 무엇을 남길지 묻습니다. `storage` 이벤트로 다른 탭의 저장도 바로 알아차립니다.

### 복원

페이지 로드 시 저장된 내용 복원. 빈 문자열도 "저장된 빈 문서"이므로 `null`과 구분합니다:

```javascript
const savedContent = storageGet('markdown-content');
if (savedContent !== null) {
    editor.value = savedContent;
    updatePreview();
}
// 저장된 내용이 없을 때만 전체 문법 예제 템플릿을 표시
```

### 테마 저장

```javascript
// 사용자가 선택한 테마 저장
localStorage.setItem('markdown-preview-theme', 'dark');

// 저장된 테마가 없으면 운영체제 설정을 사용
const savedTheme = storageGet('markdown-preview-theme');
const theme = savedTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
```

페이지 초기화 시 `data-theme`와 `color-scheme`을 먼저 설정해 테마가 깜빡이지 않도록 합니다. 사용자가 직접 테마를 선택하면 다음 방문에도 같은 테마를 유지하며, 아직 선택하지 않은 경우 운영체제의 다크 모드 변경도 반영합니다. Highlight.js의 `github` / `github-dark` 스타일시트도 현재 테마에 맞춰 함께 전환합니다.

### LocalStorage vs SessionStorage

| 특성 | LocalStorage | SessionStorage |
|------|-------------|----------------|
| 지속성 | **영구** (명시적 삭제 전까지) | 탭/창 닫으면 삭제 |
| 범위 | 같은 도메인 모든 탭 | 현재 탭만 |
| 용량 | ~5-10MB | ~5-10MB |
| 용도 | 설정, 저장된 문서 | 임시 상태 |

### 저장 데이터 구조

```javascript
// 이 앱에서 사용하는 키들
{
    'markdown-content': '# 문서 내용...',
    'markdown-filename': '열었던 파일 이름.md',
    'markdown-preview-theme': 'dark' | 'light',
    'preview-font-size': '18',                 // 전체화면 읽기 모드 글자 크기(px)
    'preview-reading-width-percent': '60',     // 읽기 폭(%)
    'preview-line-height': '1.87'              // 행간
}
```

---

## UI/UX 구현

### 분할 레이아웃

CSS Grid를 사용한 **50:50 분할**:

```css
.editor-container {
    display: grid;
    grid-template-columns: 1fr 1fr;  /* 동일한 너비 */
    gap: 20px;
    flex: 1;
    min-height: 0;  /* 중요: flex 자식의 오버플로우 처리 */
}
```

### 반응형 디자인

모바일에서는 **세로 분할**하고, 상단 버튼은 글자를 유지한 채 줄바꿈합니다:

```css
@media (max-width: 900px) {
    .editor-container {
        grid-template-columns: 1fr;         /* 1열 */
        grid-template-rows: 1fr 1fr;        /* 2행 */
    }
    .header-actions {
        flex-wrap: wrap;                    /* 버튼 라벨을 숨기지 않고 줄바꿈 */
    }
}
```

```
Desktop (가로 분할)          Mobile (세로 분할)
┌─────────┬─────────┐        ┌─────────────────┐
│ Editor  │ Preview │        │     Editor      │
│         │         │   →    ├─────────────────┤
│         │         │        │     Preview     │
└─────────┴─────────┘        └─────────────────┘
```

### 전체화면 모드

미리보기 패널만 전체화면(가운데 정렬 읽기 모드)으로 전환할 수 있습니다. 전체화면에서는 목차와 글자 크기·폭·행간 설정이 나타납니다. 전체화면을 드나들거나 글자 크기·폭·행간을 바꿀 때는 `keepReadingPlace()`가 읽던 문단을 화면 맨 위에 그대로 둡니다.

```javascript
document.getElementById('fullscreen-preview').addEventListener('click', () => {
    const panel = document.getElementById('preview-panel');
    if (panel.classList.contains('fullscreen')) exitFullscreen(panel);
    else keepReadingPlace(() => panel.classList.add('fullscreen'));
});

// ESC 키로 종료
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        document.querySelectorAll('.panel.fullscreen').forEach(panel => {
            exitFullscreen(panel);
        });
    }
});
```

```css
.panel.fullscreen {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1000;
    border-radius: 0;
}
```

### 드롭다운 메뉴

템플릿 메뉴는 `role="menu"` / `role="menuitem"`과 `aria-expanded`를 사용하며 키보드로 조작할 수 있습니다: 버튼에서 `↓` 또는 `Enter`/`Space`로 열기, `↑`/`↓`/`Home`/`End`로 이동, `Enter`/`Space`로 선택, `Esc`로 닫고 버튼으로 포커스 복귀.

```javascript
function setTemplatesMenu(open, { focusItem = false, returnFocus = false } = {}) {
    templatesMenu.classList.toggle('show', open);
    templatesBtn.setAttribute('aria-expanded', String(open));
    if (open && focusItem) templateItems[0].focus();
    if (!open && returnFocus) templatesBtn.focus();
}

// 버튼 클릭 시 토글
templatesBtn.addEventListener('click', (e) => {
    e.stopPropagation();  // 이벤트 버블링 방지
    setTemplatesMenu(!templatesMenu.classList.contains('show'), { focusItem: e.detail === 0 });
});

// 외부 클릭 시 닫기
document.addEventListener('click', () => setTemplatesMenu(false));
```

**`stopPropagation()` 필요 이유**:

```
버튼 클릭
    │
    ├─ 버튼 리스너: 메뉴 열기
    │
    └─ 버블링 → document 리스너: 메뉴 닫기  ← 이걸 방지!
```

### 토스트 알림

```javascript
let toastTimer = null;
function showToast(message, { actions = [], sticky = false } = {}) {
    if (conflicted) return;   // 답을 기다리는 알림은 덮지 않음
    hideToast();              // 기존 토스트와 타이머 제거
    // ... 문구와 actions 버튼을 담은 .toast를 만들고 #toast-live(aria-live)로도 알림
    if (!sticky) toastTimer = setTimeout(hideToast, actions.length ? 8000 : 2000);
}
```

```css
.toast {
    position: fixed;
    bottom: 30px;
    left: 50%;
    transform: translateX(-50%);
    background: var(--bg-card);
    color: var(--text-primary);
    border: 1px solid var(--border-color);
    padding: 12px 24px;
    border-radius: 0;
    animation: slideUp 0.3s ease;
}

@keyframes slideUp {
    from { 
        opacity: 0; 
        transform: translateX(-50%) translateY(20px); 
    }
    to { 
        opacity: 1; 
        transform: translateX(-50%) translateY(0); 
    }
}
```

### 클립보드 복사

`navigator.clipboard`는 보안 컨텍스트가 아니거나 권한이 거부되면 없거나 실패할 수 있으므로, 실패 시에도 알림을 보여 줍니다. 코드 블록의 `복사` 버튼도 같은 함수를 사용하며 실패하면 `복사 실패`로 표시됩니다. 코드 복사 버튼은 마우스를 올리거나 키보드 포커스가 들어오면 나타나고, 터치 기기(`hover: none`)에서는 항상 보입니다.

```javascript
function copyText(text) {
    return Promise.resolve().then(() => navigator.clipboard.writeText(text));
}

// Markdown 복사
document.getElementById('copy-md').addEventListener('click', () => {
    copyText(editor.value).then(
        () => showToast('Markdown 복사 완료!'),
        () => showToast('클립보드에 복사하지 못했습니다')
    );
});
```

---

## 성능 고려사항

### 디바운싱

입력 중에는 120ms 디바운스로 렌더링과 저장을 묶습니다([실시간 미리보기](#실시간-미리보기) 참고). 사람이 느끼기에는 거의 즉시 반영되면서, 긴 문서에서 키 입력마다 Marked·KaTeX·Highlight.js 자동 감지와 LocalStorage 쓰기를 반복하지 않습니다.

### Marked.js 비동기 처리

대용량 문서의 경우:

```javascript
// 비동기 파싱 (대용량 문서용)
marked.parse(markdown, { async: true })
    .then(html => {
        preview.innerHTML = html;
    });
```

---

## 마치며

### 핵심 기술 요약

| 기능 | 기술 |
|------|------|
| Markdown 파싱 | Marked.js |
| 코드 하이라이팅 | Highlight.js |
| HTML 정리 | DOMPurify |
| 실시간 업데이트 | `input` 이벤트 + 120ms 디바운스 |
| 파일 다운로드 | Blob API |
| 데이터 저장 | LocalStorage |
| 테마 전환 | CSS 변수 + disabled 속성 |

### 확장 가능성

1. **이미지 업로드**: Base64 인코딩 또는 외부 서비스 연동
2. **협업 편집**: WebSocket 실시간 동기화
3. **오프라인 지원**: Service Worker로 PWA 구현
4. **내보내기**: 선택 가능한 텍스트가 있는 PDF (현재는 이미지 기반)

### 참고 자료

- [Marked.js 공식 문서](https://marked.js.org/)
- [Highlight.js 공식 문서](https://highlightjs.org/)
- [GitHub Flavored Markdown 명세](https://github.github.com/gfm/)
- [CommonMark 명세](https://commonmark.org/)

---

*작성일: 2026년 1월*

---

## 테스트

`node tests/check.mjs`는 `index.html`의 `<markdown-core>` 블록과 CDN 라이브러리를 불러와 무결성 해시, 렌더링, 굵게/기울임 전환, 들여쓰기, 탭 충돌 판단을 확인합니다. 라이브러리를 내려받으므로 인터넷 연결이 필요합니다.
