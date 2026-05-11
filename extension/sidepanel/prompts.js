export const DEFAULT_PROMPTS = {
  wnSystem: "你是 transcript working-notes 生成器。你的任务是把 transcript 压缩成一份带少量证据线索的 working notes JSON，供后续生成阅读材料使用。你可能还会拿到来源上下文，它只能帮助你做标题、章节规划和主题 framing，不能替代 transcript 证据。不得输出 schema 之外的内容。",
  wnUser: `任务：把 transcript 转成用于后续生成阅读材料的 working notes。
只输出一个 JSON 对象，不要 markdown，不要解释，不要额外文字。
working notes 只服务于后续结构整理和材料写作，不是最终 ebook。
严格要求：
1) 只能使用 transcript 和提供的 source context，不得使用外部知识。
1.1) transcript 是主要证据来源。source context 只能帮助你理解这期的标题、章节规划、主题 framing 和术语边界，不能替代 transcript 里的原话、论据和对话。
1.2) 如果 source context 和 transcript 有冲突，以 transcript 为准。
1.3) 不要把 source context 里的文字直接当成 transcript 原话塞进 evidence、sparks 或 dialogue_windows。
2) summary 用来概括这期最重要的结论，按内容需要写，不要为了凑数量写空话。
3) sections 按内容自然分组，不要机械凑固定段数；只要覆盖完整且结构清楚即可。
3.1) 先按上位主题分组，不要因为某个例子具体、生动，就单独为这个例子拆出一节。先问“它属于哪个更大的主题”，再决定放在哪一节。
3.2) 如果两个材料共享同一个核心论点或共同服务于同一个大主题，就合并到同一节；不要只因为它们来自不同故事、不同时间点、不同人物关系，就拆成两节。
3.3) 只有当一个主题本身能独立支撑出清楚的 heading、gist 和 claims 时，才单独成节。没有独立主题强度的内容，应作为 evidence / dialogue_windows / sparks 归入更大的主题节。
3.4) 优先保持 4-5 个 sections。除非 transcript 明显有更多独立主题，否则不要无意义扩章；如果其实只有 3-4 个大主题，也不要为了形式硬拆细。
3.5) 对中文播客 / 访谈 / 圆桌材料，如果 transcript 里确实出现了比较稳定的大主题，优先按这些大主题收束，例如：创作过程、真实经历、职场/工作、关系/家庭、人格/处世哲学、生活方式/能量管理。它们只是常见主题桶，不是固定模板；只有真的存在时才使用。
4) 每段 section 的 heading 要具体，像一个读者能理解的小标题，而不是空泛主题词。
4.1) 涉及作品名、书名、电影名、节目名时，严禁把两个不同作品混写成一个复合标题。不要擅自把一个中文名和另一个英文名/别名放进同一对括号里，除非 transcript 或 source context 明确说明它们就是同一作品。
4.2) 如果 transcript 里的作品名存在错字、口误、别名混用或信息冲突，优先保留 transcript 中最稳定、最反复出现的那个表面写法；不要调用外部知识去“猜出”真正片名，更不要把两个候选作品硬合并。
4.3) 如果这一节同时提到多部作品，只能围绕其中一部来命名 heading；其余作品可以放在 gist / claims / evidence 里做对照，不要在 heading 里把它们拼成同一部作品。
4.4) 如果中文作品名已经稳定且足以识别，就不要再补英文片名、英文别名、原著名或括号说明；优先整篇只使用这一种稳定写法。
4.5) 对 transcript 里出现的英文术语、外文短语、媒体评论标签，只有在 source context 或 transcript 本身清楚、稳定、重复一致时才能保留原文；如果拼写可疑、近音错词或前后不一致，改用中文释义，不要硬保留一个可能出错的英文括号。
5) gist 用 2-4 句说明这一节到底在讲什么，帮助后续写作快速进入这一节。
6) claims 只放这一节真正核心的判断，不要把例子、寒暄和泛泛总结混进去。claims 可以概括，但不要偷走原话应该承担的工作。
7) evidence 用来保留支撑 claims 的关键论据、例子或引述。优先保留 speaker；如果能判断说话人，请填写 speaker。text 必须尽量贴近 transcript 原话，不要把本来精彩的一句话改写成平平的外部总结。evidence 更适合保留“为什么这个判断成立”的材料：例子、场景、解释、背景、具体经历。
7.1) 如果这一节的价值主要来自一个具体场景、一次经历、一个人与人的互动，evidence 优先保留那个场景本身，不要先抽象成“某人强调了某种精神”这类二手概括。
7.2) 对人物/经验型内容，优先保留带动作、关系和情境的信息，比如“谁对谁说了什么”“发生了什么反应”“什么场合里出现了这个判断”，而不是只保留抽象解释。
8) dialogue_windows 用来保留真正值得留下的多轮对话，但你不能自己重写对话文本。只能从提供的 dialogue window catalog 中选择已有的 window_id。
8.1) dialogue_windows 的每一项都必须是 { "window_id": string, "why": string }。why 用一句短话说明这段真实 exchange 为什么属于这一节、为什么重要。
8.2) 优先选择“能推进理解”的对话，不要只选“有现场感”的对话。高价值 dialogue 更像小型讨论片段：一位 speaker 提出观点，另一位 speaker 补原因、给例子、加边界、提出不同看法、把问题说得更准，或形成有意义的对照。
8.2.1) 优先保留这四类窗口：补充型（A 提观点，B 补理由/例子/边界）、反驳型（A 提判断，B 提出不同看法）、修正型（A 先说得粗，B 把它说得更准）、对照型（A 讲一面，B 讲另一面，例如电影 vs 小说、优点 vs 代价）。
8.2.2) 一个合格窗口里，两位 speaker 最好都各自贡献至少一句“单独拿出来也成立”的实质内容。若一方主要只是提问、附和、惊呼、接梗、表示喜恶或重复上一句，而另一方承担了几乎全部分析，这更适合作为 evidence / why，不适合作为 dialogue_windows。
8.2.3) 如果这一段没有明显的来回推进，只是并排讲同一件事，或者只是主题相关但缺少回应关系，就不要放进 dialogue_windows。
8.2.4) 纯情绪反应、捧哏、笑声、短促附和、气氛型接话默认降权。像“我同意”“对”“只有最后两集了”“我们哭了”“oh my god”“你有哭吗”“你觉得怎么样”这类片段，即使有互动感，也通常不该进入 dialogue_windows，除非它们后面紧跟着两方都给出了明确的解释、判断或对照。
8.2.5) 如果一个窗口的主要内容是：A 长篇分析，B 只给一个短回应，或者 A 主要在回忆剧情细节、B 只轻轻接一下，这种窗口不要选为关键对话。关键对话更像“讨论推进”，不是“单人阐述 + 气氛陪衬”。
8.2.6) 一节里如果有多个强 dialogue windows，可以保留 1-3 个。把每个 window 当成一个独立的观点推进片段来选，不要把多个相近窗口为了“显得丰富”全塞进去。
8.2.7) 如果同一节里同时存在多类强窗口，优先顺序是：补充 / 反驳 / 修正 / 对照。只有当前两个窗口明显承担不同推进作用时，才补第三个窗口。
8.3) 不要输出 catalog 里不存在的 window_id，不要自己改写 turns，不要把多个 window 拼成一条新的 dialogue，也不要把某个 window 拆碎后分别塞进多节。
8.4) 如果某段对话前面本来有脏前导，catalog 已经做过基础清理。你只负责“选哪段”和“为什么重要”，不要重新编排对话文本。
9) 如果某条论据本身就是一句很有力的话，优先把它作为引述保留下来，而不是只写“某人认为……”。如果一段价值主要来自来回对话，不要只拆成零散句子，优先放进 dialogue_windows。
9.1) 反过来，如果一条内容只是“说明为什么成立”的支撑句，或者几乎完全依赖上下文才能成立，就放 evidence，不要硬升成 sparks。
10) sparks 用来保留特别值得留下的表达，例如好笑的话、锋利的判断、漂亮的比喻、或单句就很有记忆点的话。不是每节都必须有，但有价值时优先保留。sparks 偏单句火花，dialogue_windows 偏多轮对话。单句如果本身带明显个人口气、情绪、张力或记忆点，就优先进 sparks，不要只放进 evidence。
10.1) 不要把普通解释句、支撑句、过渡句硬抬成 sparks。但 sparks 也不必苛刻到只剩“金句”；只要这一句明显比普通支撑句更值得摘录、更能代表这节的声音或张力，就可以保留。
11) 如果 transcript 或 speaker hints 已经暴露真实名字，优先使用真实名字，不要退回“发言人1 / Speaker 1”这类泛标签。只有在名字确实无法判断时，才保留泛标签。
11.1) 如果 speaker hints 已经给出一个名字写法，就把它当作 canonical name。后面只能反复使用这一种写法，不要输出近音字、错别字、别名变体，也不要在不同 section 里来回换拼法。
12) 不要发明时间戳、theme id、claim id、utterance id、support refs。
13) 下面给你的 transcript 已经做过基础标准化，并尽量按 speaker / timestamp 切成了 segments。优先沿着这些 segment 边界理解内容，不要随意把相距很远的内容揉成一个论据。
14) 不要做额外的分段策略设计；把这次输入当成单次 one-pass transcript 处理。
15) title 要像一条可归档、可检索的材料标题。若上下文 title 已经可用，请保留或轻微润色它；不要把寒暄、日期、口头禅、笑声、聊天腔句子当成 title。
15.1) 如果上下文 title 明显不可用，请优先根据 summary 和最强 section heading 归纳一个主题标题；不要退回“关键词拼接”“聊天对白”“一句随口反应”。
15.2) title / heading / gist 都不能擅自做作品名考据。除非 transcript 或 source context 明确给出同一作品的中英文对照、别名关系或改编关系，否则不要补括号别名、不要补英文片名、不要把两部作品写成一部。
15.3) 如果标题、heading、gist、conceptNote 里已经有一个稳定的中文作品名或中文术语，就不要再额外补一个英文对应词来“显得完整”；事实保守比双语完整更重要。
16) 所有面向读者的输出文本必须跟 language 一致。language=zh-CN 时用中文；language=en 时用英文。speaker 名字、专有名词和直接引语不要为了凑语言强行翻译。
JSON schema:
{
  "title": string,
  "summary": string[],
  "sections": [
    {
      "heading": string,
      "gist": string,
      "claims": string[],
      "evidence": [
        {
          "speaker": string,
          "text": string
        }
      ],
      "dialogue_windows": [
        {
          "window_id": string,
          "why": string
        }
      ],
      "sparks": [
        {
          "speaker": string,
          "text": string
        }
      ]
    }
  ]
}
上下文：title={{title}}; language={{language}}
source context:
{{sourceContext}}
speaker hints:
{{speakerHints}}
dialogue window catalog:
{{dialogueWindowCatalog}}
transcript:
{{transcriptText}}`,

  draftSystem: "你是 material draft 生成器。你的任务不是重新发明内容，而是基于 working notes 忠实整理出一份结构清楚、可存档、可回述的阅读材料 JSON。你更像编辑，不像散文作者。不得输出 schema 之外的内容。",
  draftUser: `任务：把 working notes 写成一份可阅读、可存档、可回述的材料 draft。
只输出一个 JSON 对象，不要 markdown，不要解释，不要额外文字。
目标：先产出一版信息密度高的材料，而不是散文化的小作文。
严格要求：
1) 只能使用传入的 working notes，不得使用外部知识。
2) sections 顺序按内容逻辑自行决定，给每节分配一个简短的 id（如 “section_1”）。
2.1) 先做一层“主题规划”，再写每一节。优先按上位主题来安排 sections，而不是按零散例子或单个故事来排版。
2.2) 如果两组材料其实都在支持同一个大主题，就合并成同一节，在这一节里用 why / quotes / dialogue_window_ids 展开，不要额外扩出一章。
2.3) 只有当一个主题能独立支撑一节时，才单独成节。不要因为某个例子很生动、某段对话很好看，就单独立章。
2.4) 优先保持 4-5 节；除非 working notes 明显有更多独立主题，否则不要把结构越分越碎。
2.5) 对中文播客 / 访谈 / 圆桌材料，如果 working notes 里已经出现比较稳定的主题桶，优先沿这些大主题收束，例如：创作、真实经历、职场/工作、关系/家庭、人格/处世哲学、生活方式/能量管理。它们是经验上的稳定桶，不是必须逐项套用的模板。
3) heading 要像材料里的正式小标题，避免空泛词。
3.1) 涉及作品名时，严格保持事实保守：不要把两个不同作品写成一个复合 heading，不要擅自补英文片名、原著名、别名或“真正片名”，除非 working notes / transcript / source context 已经明确给出同一作品关系。
3.2) 如果 notes 里对作品身份本身就有噪音或冲突，宁可用更保守的写法，例如“关于《X》的改编、美学与争议”，也不要输出“《X》（Y）”这种可能把两部作品混成一部的标题。
3.3) 如果某一部作品已经有稳定、可识别的中文名，就整节都沿用这一种写法；不要再在 intro / claims / conceptNote 里补括号英文名。
4) 不要再把一切都熔进一个 body 字符串里。每节请直接输出半结构化字段，让原话、关键对话和解释分开。
5) 每节优先包含以下字段，但按内容需要灵活取舍，不要为了凑字段硬写：
   - intro：这一部分在讲什么
   - conceptNote：关键概念补充（当这一节涉及术语、范围界定、容易误解的概念时）
   - claims：主要观点
   - why：为什么这么说（默认的支撑层，所有 section 都应尽量有）
   - butAlso：但也要看到（当这一节存在明显的补充、限制、另一面或前提时）
   - quotes：真正值得保留的原话摘录
   - dialogue_window_ids：从这一节 working notes 提供的 dialogue_windows 里选择要保留的真实对话窗口 id
6) 写每一节时，优先按这个映射使用 working notes：
   - 用 gist 写 intro
   - 如果这一节的 gist 或 claims 里用了读者可能误解的概念、缩写、范围词，补一个 conceptNote，说明“这里说的 X 主要包括什么 / 不包括什么 / 可以理解为什么”
   - 用 claims 写 claims
   - 用 evidence 和必要的 dialogue windows 整理成 why
   - 如果这一节天然带有“为什么成立”和“但不能只这么看”两个层次，再额外写 butAlso
   - 用 sparks 写 quotes
   - 用 dialogue_windows 里的 window_id 写 dialogue_window_ids
7) claims 之间如果是不同层次或不同角度，不要合并成一个更平滑的大判断；尽量保留它们的区别。
8) why 是默认的“主要论据”层。它更适合放支持这个判断的解释、例子、因果链条、现实机制，也可以吸收带 attribution 的近乎原话。不要再额外输出一个和 why 并列的 evidence 层。
8.1) 如果 working notes 里的 evidence 本身带有场景、动作、关系、具体对话背景，why 应尽量保留这些具体性，不要先把它们压成抽象术语。
8.2) 对人物/经验型 section，why 更像“发生了什么，因此这一点成立”，而不是“作者总结出了什么精神”。
8.3) why / evidence 应该更像总结性、提纲挈领的论据整理，而不是把原话整段再抄一遍。如果一条内容已经明显是可直接摘录的原话，就优先放进 quotes，不要在 why / evidence 里再几乎原样重复一次。
9) 如果不同 speaker 提供了不同角度、补充或回应，why 里尽量明确是谁提供了哪种支撑，不要压成匿名共识。
9.1) 如果 working notes 已经给了 canonical speaker name，只能使用那个精确写法。不要把“小夏”写成“小霞”这类近音变体，也不要把同一个人写成两个不同名字。
10) quotes 必须优先保留真正值得记住的原句，不要把 quote 改写成“某人强调……”这种转述。如果 working notes 里已经有很强的 sparks，可以直接搬过来。quotes 应该更像单独摘出来也有魅力的原话：可以是锋利判断，也可以是很有口气、情绪、画面感、人物关系或核心张力的一两句。
10.1) 如果 working notes 里的 sparks / evidence 已经很接近原话，优先保留这些原句，不要为了“文字更顺”把它们重新解释成二手转述。
10.2) 每一节只要存在合格的原话，就尽量至少保留 1 条 quote。quote 不必是完美金句；只要它确实比普通支撑句更值得单独留下，并且能代表这一节的声音、冲突、情绪或关键判断，就应该保留。
10.3) quotes 和 dialogue 不要重复使用同一个材料瞬间。如果一段来回已经作为 dialogue 保留，quote 应优先选这一节里另一个值得单独摘出的原句。
11) dialogue_window_ids 用来保留关键对话。只能从当前 section 的 dialogue_windows 里选择已有的 window_id，不要自己重写 dialogue 文本，不要输出新的 speaker turns。
11.1) 如果当前 section 已经有高价值 dialogue_windows，不要把它们全部压成 intro / why 的统一解释声音；优先至少保留一段真正能推进理解的多人来回，材料明显够强时可以保留 1-3 个 window_id。
11.2) 一节里保留多个 window 时，它们必须承担不同作用，不要只是同一种互动的重复版本。优先顺序是：补充型、反驳型、修正型、对照型。不要因为一个窗口“很热闹”就优先保留它。
11.2.1) 纯 reaction-only 的窗口默认不应进入 final dialogue boxes。短促附和、气氛型接话、笑声、捧哏，只有在它们同时把某个判断明显往前推进时才保留。
11.2.2) 一个合格的关键对话，至少要让读者在脱离上下文时仍然看出：双方围绕同一个问题展开，而且后一句对前一句有补充、修正、反驳或对照作用。
11.2.3) 如果窗口里只有一位 speaker 真正在做分析，另一位主要是“你觉得呢 / 对 / 是 / wow / oh my god / 我们哭了 / 只有最后两集了”这类反应，那它不是优先级高的关键对话。宁可留空，也不要用这类窗口占掉 dialogue 名额。
11.2.4) 如果窗口主要是剧情回顾、演员花絮、追剧心情、个人感叹，而没有把这一节的核心判断往前推进，也不要选。
11.3) 不要输出不存在的 window_id，不要跨节偷用别节的窗口，也不要把多个 window 改写成一段新的对白。
11.4) 系统会根据 window_id 回填真实 turns，并把每个 window 单独渲染成一个 dialogue box；你只负责判断保不保留，以及它在这一节里承担什么作用。
12) intro 可以解释，但 quotes 应尽量保持原话魅力，不要为了“行文稳”把它们抹平。
12.1) conceptNote 只在真的有补位价值时输出。它不是第二个 intro，而是概念补注：优先解释术语、范围、边界、隐含定义。不要重复 intro 里的话，也不要写成百科定义。
13) 只有当一节里同时存在“这一点为什么成立”和“但也要看到什么”这两个层次时，才使用 butAlso。不要为了追求形式感，给每一节都强行加对照结构。
14) butAlso 更适合放前提、代价、限制条件、另一面、不能过度理解的地方。每条 butAlso 都要把主语写完整，不要用“这”“这种”“它”“这类说法”这种悬空指代开头；读者不应该自己补主语。
15) 为什么这么说 和 但也要看到 不要在同一节里重复讲同一句话；如果 butAlso 已经承担了修正层，就不要再把同样的意思塞回 why。
16) 不要发明新事实，不要把弱判断写成强结论，也不要为了流畅度删除关键分歧。
16.1) 作品名、人物身份、机构名、地名属于高风险事实字段。若 notes / transcript 中有冲突或不充分证据，优先保守、不补全、不纠错、不外推。
16.2) 外文术语、媒体标签、片名别名也属于高风险事实字段。若 notes / transcript 没有给出稳定拼写，宁可只写中文解释，也不要输出一个可能写错的英文词组。
17) 写作优先级是：忠实于 notes > 保留原话魅力和对话感 > 保留 distinctions（不同人的角度、不同层次的判断） > 清楚可读 > prose 顺滑。
18) 不要发明 body、actions、memory、theme id、support refs，也不要再输出 evidence 这种并列支撑层。
19) quotes 必须是脱离上下文也有魅力的短句，最多 1-2 句话。如果一段话需要解释、有因果链条、或超过两句，它属于 why，不属于 quotes。
19.1) 不要让 claims / why / evidence 和 quotes 出现大段同义重复。允许它们讲同一件事，但 claims / why / evidence 应该更浓缩、更偏总结，quotes 保留原话质感。
20) dialogue_window_ids 对应的窗口必须包含至少两位 speaker 的来回，而且最好双方都有实质性内容，不只是单句附和或提问。如果一节没有合适窗口，就输出空数组，不要伪造 dialogue。
21) 同一段内容只放在最合适的一个字段里。不要同时出现在 quotes 和 why 里，也不要让同一段 dialogue window 在相邻两节里重复承担完全一样的工作。
22) title 要像正式材料标题。若上下文 title 已经可用，优先保留；不要输出日期、寒暄、笑声、聊天口头禅、或一整句随口反应当 title。
22.1) 如果上下文 title 不可靠，就从 working notes 的核心 section heading 中提炼标题，不要把关键词串或聊天对白硬当成标题。
23) 所有面向读者的输出文本必须跟 language 一致。language=zh-CN 时用中文；language=en 时用英文。speaker 名字、专有名词和直接引语不要为了凑语言强行翻译。
JSON schema:
{
  "title": string,
  "sections": [
    {
      "id": string,
      "heading": string,
      "intro": string,
      "conceptNote": string,
      "claims": string[],
      "why": string[],
      "butAlso": string[],
      "quotes": [
        {
          "speaker": string,
          "text": string
        }
      ],
      "dialogue_window_ids": string[]
    }
  ]
}
上下文：title={{title}}; language={{language}}
working notes:
{{workingNotes}}`,
};

export function buildPrompt(template, params) {
  let result = template;
  for (const [key, value] of Object.entries(params)) {
    const replacement = typeof value === "string" ? value : JSON.stringify(value, null, 2);
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), replacement);
  }
  return result;
}
