# NCE 手机精练

这是一个给 iPhone 用的新概念英语练习页。页面主体是仓库根目录的 `index.html`。线上地址：

https://xymgithub.github.io/nce-learning-english/

这个项目要解决的事情很具体：在手机上按课练习单词、语法、精听和背诵，并且朗读必须走已经生成好的静态 MP3，而不是 iPhone 自带的机器音。

后续任何人或其他 AI 给这个项目加新课，都只按本文生成课程 JSON。不要另发明字段名、文件名或音频路径。

---

## 1. 这个项目是做什么的

学习者打开网页后，可以按“两课一组”练习，例如 L29-30、L31-32。每一组课包含：

- 单词卡
- 语法讲解
- 语法题
- 精听连播
- 背诵、全文背诵、拼句
- 错题和复习

页面上的英文朗读优先播放仓库里的静态音频：

```text
audio/<课程id>/us/<音频键>.mp3
audio/<课程id>/uk/<音频键>.mp3
```

这些 MP3 由 GitHub Action 使用 Kokoro 生成。不要把有道音频、`edge-tts` 产物或教材原声放进这个公开仓库。

当前已有 `nce1_l29_30` 和 `nce1_l31_32`，都以 `courses/` 里的 JSON 为准。
GitHub Pages 在构建时自动生成 `courses/catalog.json`，课程列表按册和课号排序，点选后才加载课文。已经导入过这些课也无需重复操作：正式课走站点发布的版本，旧练习进度按原 ID 保留；其他本地自定义课仍可使用。

---

## 2. 手机上怎么用

1. 用 iPhone 的 Safari 打开 https://xymgithub.github.io/nce-learning-english/
2. 如果刚更新过页面，先下拉刷新。
3. 点左上角课程名，从课程目录切换。正式课无需粘贴 JSON。
4. 底部五个入口：
   - **总览**：单词卡、语法讲解。点单词旁的喇叭听单词。点句子里的单词可查词。
   - **语法题**：做本课练习。
   - **精听**：逐句播放静态音频，可调速度、停顿、循环，也可录音对比。
   - **背诵**：单句开口、全文背诵、拼句。可先点“听原音”。
   - **错题**：查看收藏和错题。
5. 点顶部“美音”或“英音”，会直接切换口音。
6. 右上角 **数据 → 下载进度备份**：将 JSON 保存到 iPhone 的「文件」。它包含练习、错题、收藏和设置，不包含课程文件、MP3 或录音。
7. 在同一入口点 **从文件恢复**，选备份文件并确认。恢复会替换本机学习记录；旧版从剪贴板复制的备份也可以在 **自定义课程 / 粘贴旧备份** 里恢复。自定义课可以单独通过 **复制当前课 JSON** 留存。

朗读时如果提示“点一下继续播放”，再点一次即可。这是 iPhone 暂时拦住了自动播放，不是改用了机器音。

---

## 3. 以后怎么加一课

以 L33-34 为例。

1. 按第 5 节的规则生成完整 JSON。
2. 文件必须保存为：

```text
courses/nce1_l33_34.json
```

3. 提交到 `main`。
4. 打开仓库 **Actions**，等待 **Generate NCE Static MP3 Audio** 变成绿勾。
5. 确认出现目录：

```text
audio/nce1_l33_34/us/
audio/nce1_l33_34/uk/
```

6. 等 GitHub Pages 更新后在 iPhone 刷新一次，新课会自动出现在目录；不需要再导入 JSON。

音频生成与 Pages 发布目前仍是两条流程：课文可能先上线，音频后到。如果 Actions 已生成 MP3 但线上仍未更新，重新运行 `pages build and deployment`；[使用 `GITHUB_TOKEN` 推送的提交不会自行触发分支式 Pages 构建](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#troubleshooting-publishing-from-a-branch)。

不要把 JSON 放在仓库根目录。不要手工改 MP3 文件名。不要只导入 JSON 却不提交到 `courses/`，否则页面能显示课文，但没有对应静态音频。

如果 Action 失败，先检查仓库 **Settings → Actions → General → Workflow permissions** 是否为 **Read and write permissions**，然后重新运行该 Action。

---

## 4. 仓库里各部分负责什么

| 路径 | 作用 |
|---|---|
| `index.html` | 唯一正在使用的 App |
| `courses/nce*.json` | 正式课程来源，页面和音频生成共用 |
| `courses/catalog.json` | Jekyll 模板，构建后生成正式课程 ID 列表，无需手工维护 |
| `js/course-library.js` | 课程目录、按需加载、可替换课程缓存和本地自定义课 |
| `js/progress-store.js` | 本地进度、备份和恢复，与可重新下载的课程数据分开 |
| `audio/<课程id>/us/` | 美音 MP3 |
| `audio/<课程id>/uk/` | 英音 MP3 |
| `scripts/generate_nce_audio.py` | 生成缺失的 MP3，已有文件默认不重做 |
| `.github/workflows/generate-nce-audio.yml` | 提交课程 JSON 后自动生成音频 |

维护时不要改这些约定，除非同时改 App、生成脚本和 Action。

修改任何已发布课程，都改 `courses/<id>.json` 并提高 `dataVersion`。句子和题目的 ID 会关联现有进度：已有 ID 不要重排或复用给不同内容。逐课准备新内容仍然只需要改相应的 JSON。

如果某课英文改了，需要重新生成对应 MP3。默认脚本会跳过已存在的文件。这时要运行：

```bash
python3 scripts/generate_nce_audio.py --accent both --force
```

或者删掉该课 `audio/<课程id>/` 后再让 Action 重新生成。

本地预览使用 `jekyll serve --baseurl /nce-learning-english`，打开 `http://localhost:4000/nce-learning-english/`；直接双击 HTML 或用普通文件服务器服务源目录，不会渲染课程目录模板。可用 `node --test tests/*.test.js` 检查课程和进度逻辑。

音频容量看总字节和发布耗时，不看一个目录里有几个文件。现有两个双口音课程组共 372 个 MP3、约 2.59 MiB。按第一册每两课一组粗估，100–200 个课号约是 65–130 MiB，不包括整篇音轨，也不能代表第二册长课文。后续可以从同一份课程内容生成整篇音轨给「口袋听」，保留句子音轨给点句、跟读和拼句；不需要录两套，也不需要把整册塞进一个 MP3。

---

## 5. 课程 JSON 的唯一规则

任何 AI 生成后续课程时，必须遵守本节。字段名、大小写、文件名、音频键都不要改。

### 5.1 文件和课程 id

- 第一册继续两课一组，文件名和 `id` 必须完全一致。
- 分组用 `nce<册数>_l<起始课>_<结束课>`；单独发布长课文时可用 `nce<册数>_l<课号>`，例如 `nce2_l1`，其 `lesson` 为 `"1"`。
- 课号不足两位时不补零，但必须写成用户指定的课号。当前项目使用：
  - `nce1_l29_30`
  - `nce1_l31_32`
  - 下一组必须是 `nce1_l33_34`
  - 再下一组必须是 `nce1_l35_36`
- 文件路径必须是 `courses/<id>.json`
- 根节点必须是一个 JSON 对象，不能是数组。
- 文件编码必须是 UTF-8。
- 必须是合法 JSON：双引号、无注释、无尾逗号。

### 5.2 根字段

必须包含这些字段，顺序建议如下：

```json
{
  "schemaVersion": 1,
  "dataVersion": 1,
  "id": "nce1_l33_34",
  "book": 1,
  "lesson": "33-34",
  "title": "NCE1 L33-34",
  "subtitle": "本课中文要点",
  "vocab": [],
  "grammar": [],
  "sentences": [],
  "wordDict": {},
  "quiz": []
}
```

硬性要求：

| 字段 | 规则 |
|---|---|
| `schemaVersion` | 必须是数字 `1`，不能写成字符串 |
| `dataVersion` | 新课写 `1`。以后修改同一课内容时加 1 |
| `id` | 必须等于文件名去掉 `.json` |
| `book` | 数字，第一册写 `1` |
| `lesson` | 字符串，例如 `"33-34"` |
| `title` | 非空字符串，例如 `"NCE1 L33-34"` |
| `subtitle` | 非空中文短句，概括本课语法 |
| `vocab` | 非空数组 |
| `sentences` | 非空数组 |
| `quiz` | 非空数组 |
| `grammar` | 数组，不要改名为 `grammarNotes` |
| `wordDict` | 对象，不要做成数组 |

不要增加 `audioBase`，除非明确要改音频根路径。默认音频路径由 `id` 决定。

### 5.3 `vocab`

每个单词对象必须有：

```json
{
  "word": "garden",
  "ipa": "/ˈɡɑːdn/",
  "pos": "n.",
  "zh": "花园",
  "lessonTag": "L33",
  "example": "She's in the garden."
}
```

规则：

- `word` 用课文中的原形或固定短语，小写。短语保留空格，例如 `put on`。
- 不要在 `word` 里写音标或中文。
- `ipa` 用英式或本课采用的音标，两侧保留斜杠。
- `pos` 用短词性，例如 `n.` `v.` `adj.` `prep.` `phr.`
- `zh` 写中文释义。
- `lessonTag` 只能是 `L` 加课号，例如 `L33`、`L34`。
- `example` 必须是完整英文句子，优先使用本课 `sentences[].en` 里已经出现的原句。
- 同一课 `word` 不得重复。

### 5.4 `grammar`

每条语法对象必须有：

```json
{
  "title": "现在进行时",
  "formula": "主语 + am/is/are + V-ing",
  "note": "中文说明。",
  "examples": [
    "She's sitting under the tree."
  ]
}
```

规则：

- `examples` 必须是字符串数组，不要写成对象数组。
- 例句优先复用 `sentences[].en` 的原文，标点和大小写也要一致。
- 如果例句不在 `sentences` 里，也可以保留，但必须是完整英文句。生成脚本会为这些额外句子单独做音频。

### 5.5 `sentences`

这是精听、背诵和拼句的正文。每句必须有：

```json
{
  "id": "s1",
  "group": "L33 课文原句",
  "en": "Come in, Amy.",
  "zh": "进来，艾米。",
  "marked": "<strong>Come</strong>‿in, <strong>Amy</strong>.",
  "chunks": ["Come", "in,", "Amy."],
  "distractors": ["Comes", "on"]
}
```

规则：

- 新课 `id` 从 `s1` 连续编号。已发布课新增句子用未使用的 `sN`；修订时保留仍在使用的 ID，不为编号连续重排。
- 音频文件名直接使用这个 `id`，例如 `s1.mp3`。
- `en` 是要朗读的英文原句。不要在 `en` 里加 HTML。
- `zh` 是对应中文。
- `group` 用 `L33 课文原句` 或 `L34 动作操练` 这种写法。
- `marked` 用于精听里的重音和弱读显示：
  - 重读用 `<strong>...</strong>`
  - 弱读用 `<span class="weak">...</span>`
  - 连读可用 `‿`
  - 不要使用其他 HTML 标签
- `chunks` 是拼句用的词块数组，拼回去应能还原 `en` 的语序。
- `distractors` 是拼句干扰项，2 个左右，不要和正确词块完全重复到无法区分。
- 同一课不要出现两句完全相同的 `en`。音频按句子 `id` 保存，但播放时也会按英文原文匹配句子。

### 5.6 `wordDict`

`wordDict` 用于点句子中的单词查词。键必须是小写英文单词，不要带标点。

```json
"garden": {
  "base": "garden",
  "us": "/ˈɡɑːrdn/",
  "uk": "/ˈɡɑːdn/",
  "pos": "n.",
  "zh": "花园"
}
```

规则：

- 课文句子里出现的英文单词，都应尽量收入 `wordDict`。
- 键用小写，例如 `amy`、`don't` 这种带撇号的词不要拆错；普通单词去掉句末标点。
- 变形词要写 `base`，例如 `sitting` 的 `base` 是 `sit`。
- 必须有 `us`、`uk`、`pos`、`zh`。
- `vocab` 里的单词也要出现在 `wordDict` 中。

### 5.7 `quiz`

每课建议 18 题，顺序固定为：

1. `q1` 到 `q7`：`mcq`
2. `q8` 到 `q12`：`fill`
3. `q13` 到 `q15`：`transform`
4. `q16` 到 `q18`：`match`

每题都必须有 `id`、`type`、`tag`、`q`、`explain`。

选择题：

```json
{
  "id": "q1",
  "type": "mcq",
  "tag": "现在进行时",
  "q": "She _____ under the tree.",
  "options": ["sit", "siting", "is sitting", "sits"],
  "answer": 2,
  "explain": "现在进行时用 be + V-ing。"
}
```

- `options` 必须是 4 个字符串。
- `answer` 必须是数字，表示正确选项下标，从 `0` 开始。不要写成 `"C"` 或正确答案文本。

填空题：

```json
{
  "id": "q8",
  "type": "fill",
  "tag": "动词-ing变化",
  "q": "It's _____ (跑) across the grass.",
  "answer": ["running"],
  "explain": "run 要双写 n 再加 -ing。"
}
```

- `answer` 必须是字符串数组，即使只有一个答案。

改写题：

```json
{
  "id": "q13",
  "type": "transform",
  "tag": "疑问与回答",
  "q": "改为一般疑问句：\nTim is in the garden.",
  "answer": ["Is Tim in the garden?"],
  "explain": "把 is 提到句首。"
}
```

- `answer` 必须是字符串数组。
- 如果有缩写和完整形式两种都算对，就都写进去。

连线题：

```json
{
  "id": "q16",
  "type": "match",
  "tag": "动宾搭配",
  "q": "将动作与宾语连线：",
  "pairs": [
    ["typing", "a letter"],
    ["cooking", "a meal"]
  ],
  "explain": "typing a letter；cooking a meal。"
}
```

- `pairs` 必须是数组，每一项是 `[左边, 右边]` 两个字符串。

不要使用其他 `type`。不要省略 `id`。

### 5.8 音频键是怎么从 JSON 算出来的

生成脚本和 App 使用同一套规则。AI 不需要手写 MP3，但写 JSON 时必须让这些键稳定。

把任意文本转成 slug 的规则是：

1. 转成小写
2. 去掉首尾空格
3. 把所有非 `a-z`、非 `0-9` 的连续字符换成一个 `_`
4. 去掉开头和结尾的 `_`
5. 最长 64 个字符
6. 如果结果为空，用 `item`

例如：

| 原文 | slug |
|---|---|
| `put on` | `put_on` |
| `Come in, Amy.` | `come_in_amy` |
| `She's typing a letter.` | `she_s_typing_a_letter` |

音频文件对应关系：

| 内容 | 音频键 | 文件 |
|---|---|---|
| 句子 `s1` | `s1` | `audio/<id>/us/s1.mp3` |
| 单词或短语 `put on` | `w_put_on` | `audio/<id>/us/w_put_on.mp3` |
| 不在 `sentences` 里的例句 `Put on your coat.` | `p_put_on_your_coat` | `audio/<id>/us/p_put_on_your_coat.mp3` |

生成脚本会自动收集这些内容：

- 全部 `sentences[].id` + `sentences[].en`
- 全部 `vocab[].word`
- `vocab[].example` 中没有出现在 `sentences[].en` 的句子
- 全部 `wordDict` 的键，以及其中的 `base`
- 全部 `grammar[].examples` 中没有出现在 `sentences[].en` 的句子

所以：

- 句子英文一旦写定，不要只改标点却不重新生成音频。
- 单词大小写不影响音频键，但 JSON 里仍统一小写。
- 不要自己发明 `audioKey` 字段。当前 schema 没有这个字段。

### 5.9 生成后必须自检

提交前逐项确认：

1. 文件名、`id`、`lesson` 三者对应。
2. `schemaVersion` 是数字 `1`。
3. 新课 `sentences[].id` 从 `s1` 连续编号；已有课保留旧 ID。
4. 新课 `quiz[].id` 从 `q1` 连续编号；已有课保留旧 ID。`type` 只使用 `mcq`、`fill`、`transform`、`match`。
5. `mcq.answer` 是数字下标。
6. `fill`、`transform` 的 `answer` 是数组。
7. `wordDict` 覆盖课文中的单词。
8. JSON 可以被标准解析器读取。
9. 没有 Markdown，没有注释，没有多余字段依赖。

### 5.10 给 AI 的固定任务说明

如果用户只说“生成下一课 JSON”，默认按下面做，不要改规则：

```text
先阅读仓库 README.md。
查看 courses/ 里已有的最大课号，生成下一组两课的 JSON。
文件名、id、字段、句子编号、题目编号和音频键规则必须与 README.md 完全一致。
参考 courses/nce1_l31_32.json 的结构，但课文内容必须是新课本身的内容。
只输出或只写入 courses/<新id>.json。
不要生成 MP3，不要改 index.html，不要改音频目录。
```

如果用户指定了课号，就用指定课号，不要自行改成别的分组方式。

---

## 6. 分支约定

- `main`：线上 GitHub Pages 使用的分支。课程 JSON 和音频最终都要进 `main`。
- `cursor/v1-static-audio-081c`：第 1 版静态音频播放修复。

以后如果继续改 App，先在新分支完成，确认后再进入 `main`。只加新课时，直接把符合本文规则的 JSON 提交到 `main`，让 Action 生成音频。
