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
audio/<课程id>/us/<音频键>-<内容指纹>.mp3
audio/<课程id>/uk/<音频键>-<内容指纹>.mp3
```

这些 MP3 由 GitHub Action 使用 Kokoro 生成。已有未带指纹的 MP3 继续可用。不要把有道音频、`edge-tts` 产物或教材原声放进这个公开仓库。

当前已有 `nce1_l29_30` 和 `nce1_l31_32`，都以 `courses/` 里的 JSON 为准。
GitHub Pages 在构建时根据 `published/` 自动生成 `courses/catalog.json`：只有已经备齐音频的课程才出现。课程列表按册和课号排序，点选后才加载课文。已经导入过这些课也无需重复操作：正式课走站点发布的版本，旧练习进度按原 ID 保留；其他本地自定义课仍可使用。

---

## 2. 手机上怎么用

1. 用 iPhone 的 Safari 打开 https://xymgithub.github.io/nce-learning-english/
2. 如果刚更新过页面，先下拉刷新。
3. 点左上角课程名，从课程目录切换。正式课无需粘贴 JSON。
4. 首页有两个入口：
   - **口袋听**：一键播放或续听课文原句，播完即停；操练句仍在精听里。跟随顶部口音和精听倍速。换口音或音轨更新后，从原来的那句开头继续；如果那句已移除，则从头开始。听到卡住的句子，可点 **标为难句**；听完可重听难句和已有的背诵错句，也可以从首页的 **我的难句** 直接回到该句。
   - **继续今天**：默认 45 分钟，也可选 15 或 30。按到期复习、盲听与对照、语法/核心句练习、结尾回想依次学习。任务做完就收尾，不强制凑满时间。可以返回后继续，或把某项顺延到明天。计时只估算前台活动，锁屏后播放不依赖计时器。
5. 底部五个入口：
   - **总览**：单词卡、语法讲解。点单词旁的喇叭听单词。点句子里的单词可查词。
   - **语法题**：做本课练习。
   - **精听**：逐句播放静态音频，可调速度、停顿、循环，也可录音对比。
   - **背诵**：单句开口、全文背诵、拼句。全文可以用语音识别或输入文字，报告只显示原文词覆盖和未匹配词，不给发音或流利度打分。
   - **错题**：直接重做原题或回想原句，答完才显示参考。答对后依次隔 1/3/7 个自然日复查，最后一次答对后移出；到期答错则明天再来。提前练习不改变排程，生词收藏与加入复习是两个独立操作。
6. 点顶部“美音”或“英音”，会直接切换口音。
7. 右上角 **数据 → 下载进度备份**：将 JSON 保存到 iPhone 的「文件」。它包含练习、续听位置、难句、今日计划、错题、收藏和设置，不包含课程文件、MP3 或录音。
8. 在同一入口点 **从文件恢复**，选备份文件并确认。恢复会替换本机学习记录；旧版从剪贴板复制的备份也可以在 **自定义课程 / 粘贴旧备份** 里恢复。自定义课可以单独通过 **复制当前课 JSON** 留存。

朗读时如果提示“点一下继续播放”，再点一次即可。这是 iPhone 暂时拦住了自动播放，不是改用了机器音。

### iPhone 真机验收

这是播放器和进度功能改动后的验收清单，日常发新课仍只需通过发布检查：

- 在 Safari 进入口袋听，锁屏并让音轨跨过多个句点：应连贯播放，整篇播完即停，不重复也不混入操练句。
- 用锁屏媒体键、蓝牙耳机各暂停和继续一次；接听一通来电后确认音频没有同时播放另一模式，手动继续时应接近中断处。
- 暂停在中间、关闭页面后重开：同口音应接近原时间；换口音应回到同一句开头。切到逐句精听，应只听到当前模式的音频。
- 下载备份到「文件」，再通过 **数据 → 从文件恢复** 导入，确认难句、今日计划和续听还在；如测试全文背诵，确认真实麦克风和语音识别可用，拒绝权限后仍可使用文字输入。

---

## 3. 以后怎么加一课

以 L33-34 为例。

1. 按第 5 节的规则生成完整 JSON。
2. 文件必须保存为：

```text
courses/nce1_l33_34.json
```

3. 提交到 `main`。
4. **Publish NCE Courses and Audio** 会自动校验课文、生成缺失或改过的英美音、确认静态站点所需文件齐全，再更新 GitHub Pages。完成后刷新 iPhone 就能选课，不需要导入 JSON，也不需要手动重跑 Pages。一次可以提交多组课。

如发布失败，线上目录仍使用上一次完整的课程和音频。去仓库 **Actions → Publish NCE Courses and Audio** 看失败步骤，修正源文件后提交；临时错误可以重跑该工作流。

只编辑 `courses/` 里的源 JSON。不要手工改 `published/`、MP3 文件名、`audioFiles` 或 `audioRecipe`。手动导入自定义课仍不会触发音频生成。

---

## 4. 仓库里各部分负责什么

| 路径 | 作用 |
|---|---|
| `index.html` | 唯一正在使用的 App |
| `courses/nce*.json` | 唯一手工维护的课程来源 |
| `published/` | 自动生成的正式课程版本，包含每个实际音频文件的映射 |
| `courses/catalog.json` | Jekyll 模板，只列出已就绪的正式课程，无需手工维护 |
| `js/course-library.js` | 课程目录、按需加载、可替换课程缓存和本地自定义课 |
| `js/progress-store.js` | 本地练习和续听进度、备份和恢复 |
| `js/pocket-player.js` | 整篇播放、时间点与版本安全的续听 |
| `js/study-flow.js`、`js/study-ui.js` | 今日任务、间隔复查和作答界面 |
| `audio/<课程id>/us/` | 美音 MP3 |
| `audio/<课程id>/uk/` | 英音 MP3 |
| `scripts/generate_nce_audio.py` | Kokoro/FFmpeg 音频渲染工具 |
| `scripts/publish_courses.py`、`scripts/pocket_audio.py` | 拼接整篇音轨、准备并验证完整快照，重用未修改的音频 |
| `.github/workflows/generate-nce-audio.yml` | 从校验到 Pages 发布的自动流程 |

维护时不要改这些约定，除非同时改 App、生成脚本和 Action。

修改任何已发布课程，都改 `courses/<id>.json` 并提高 `dataVersion`。句子和题目的 ID 会关联现有进度：已有 ID 不要重排或复用给不同内容。逐课准备新内容仍然只需要改相应的 JSON。

改英文只重做相关片段，两种口音使用新 URL，避免 Safari 继续读旧音频；只改中文或语法题不会重做未变化的音频。旧音频仍留存，保证打开旧版课程或尚未刷新的页面也有文件可用。

本地预览使用 `jekyll serve --baseurl /nce-learning-english`，打开 `http://localhost:4000/nce-learning-english/`；直接双击 HTML 或用普通文件服务器服务源目录，不会渲染课程目录模板。可用 `node --test tests/*.test.js` 检查课程和进度逻辑。

如测试环境已装 Playwright 和 Chromium，可运行 `node tests/study-browser.cjs` 检查手机尺寸下的学习和备份流程。可用 `NCE_PREVIEW_URL` 指定本地 Pages 预览地址（服务端需支持 MP3 Range 请求），用 `NCE_CHROMIUM` 指定已有 Chromium 的路径。这个测试不覆盖 iPhone 系统接管音频的行为。

口袋听从同口音的短 MP3 解码后拼接，保留原本的短停顿，再一次性编码为整篇 MP3。时间点从解码后的样本数计算。每篇只增加两条整轨（美音和英音），不重跑语音合成；相同的原句顺序和片段会重用现成整轨。版本化 `pocketTracks` 和 MP3 由发布脚本一起生成、核验，不手填。旧音轨和逐句 MP3 的路径继续可用。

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
- `group` 用 `L33 课文原句` 或 `L34 动作操练` 这种写法。正式发布的课至少有一组以 `L<课号> 课文原句` 标注的原文，按 `sentences` 中的顺序拼成该课口袋听音轨。第一册可以是两课一组；第二册可用 `nce2_l1`、`L1 课文原句` 编排单篇长课文。操练、词汇和语法例句不进入整轨。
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
