# 词形与关联词数据

`relations-data.js` 是 Wiktionary 德语词典的筛选与转换数据，署名 **Wiktionary 贡献者**，采用 [Creative Commons Attribution-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-sa/4.0/)；许可全文见 https://creativecommons.org/licenses/by-sa/4.0/legalcode 。该许可适用于本词典数据，和应用代码、课程原始词表分别管理。

来源：[德语 Wiktionary](https://de.wiktionary.org/)，由 [Wiktextract](https://github.com/tatuylonen/wiktextract) 提取，经 [Kaikki 原始数据下载](https://kaikki.org/dewiktionary/rawdata.html) 取得。词条及贡献历史可通过 `https://de.wiktionary.org/wiki/词头` 和页面的“Versionsgeschichte”查看。菜单最底部的小字“来源与许可”可展开查看贡献者、原始词典、结构化数据和许可。

当前使用 2026-11-01 的 dewiktionary 快照。原始下载地址为 https://kaikki.org/dewiktionary/raw-wiktextract-data.jsonl.gz ，该地址会更新；实际输入压缩文件的 SHA-256、日期与来源记录在生成文件的 `source` 中。原始文件缓存于 Git 忽略的 `tmp/dictionaries/`，不随应用打包。

转换包括：仅保留两门课程词表词头的德语基础词条；保留词性、性别、词典义项、相关的义项编号和使用说明；选择名词主格复数、动词主要变化及助动词、形容词比较级和最高级；派生与构词、相关词分别最多取 12 项，优先课程已有词，其次按词长与字序排列。关联是原词典显式记录，不根据拼写相似性推断；未覆盖的词不生成替代内容。

关联词的词性保留来源关系中的明确标注，并通过第二次扫描同一词典、读取该词自身的基础词条补充；可能保留多个词性，缺少信息时不猜测。缺少词典复数时，仅按词表明确的纯后缀或已为复数的标记展示，不从横线推断复数。词条匹配保留大小写和变音符号，统一 Unicode NFC、去除首尾空白及课程词头末尾的星号，动词另去除课程标记的可分前缀分隔符、反身代词及介词搭配；词性和已知名词冠词用于区分候选。中文释义和词典德语义项之间不做自动语义消歧，可能保留多个候选。

默认摘要显示每个匹配词条的首选词形，少数多义动词按课程用法选取第二分词对应的词条。阳性弱变化要求单数第二、三、四格均有相同的 -n 或 -en 形式。常用介词的支配格由共享查询层单独整理，不依赖词典义项标签。展开“更多词形与关联词”可查看保留的变体、义项和关联词。

重建命令（从仓库根目录，Node.js 22+；输入支持 JSONL 或 gzip）：

```powershell
node tools/build-related-words.mjs tmp/dictionaries/dewiktionary-2026-11-01.jsonl.gz 2026-11-01
node tests/test-relations.mjs
```

普通构建直接打包已提交的数据，不联网下载词典，也不要求客户端安装词典工具。维护者更新来源时应核对该页日期、保存输入文件哈希、复核覆盖与义项/词形样例，再提交生成数据；不要仅重写日期。对提取结果的纠正应优先在 Wiktionary 上游完成，然后更新快照。

## 维护离线配图

将最终图片放入 `shared/pictures/`，在 `pictures-data.js` 登记文件名、词头列表和署名。优先使用语义明确的实拍 WebP，短边至少 480 px，长边最多 1080 px。核对原图的再分发和修改许可，记录作者、许可名称与链接、原始页面。OpenMoji 补充插图保留编号和统一署名。

匹配顺序为冠词加词头、词性加词头、原词头。多义词可只登记限定词头，例如 `der See` 与 `die See`。缺少合适配图时允许留空，在 `tests/web.cjs` 核对例外。替换后删除不再引用的文件。构建网页版后执行 `pnpm --dir tests test:web`，检查清单、解码、尺寸、署名格式和课程覆盖。图片语义与授权仍需人工复核。
