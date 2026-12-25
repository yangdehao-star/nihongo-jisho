# 日语词典 N5-N1

一个离线可用的日语学习 PWA，按 JLPT N5 到 N1 整理单词和语法，适合个人自学使用。

## 功能

- 查单词：支持日语、假名、罗马字和中文反查，共 7,809 词。
- 查语法：526 个语法点，含接续、说明和例句，可按等级浏览或搜索。
- 错题本：手动加入，每次最多测试 10 个词，先复习再做题，连续答对两次自动移出。
- 离线使用：首次打开后数据缓存在本机。

## 在 iPhone 上安装

用 Safari 打开网站，点“分享”，再选“添加到主屏幕”。

## 目录结构

```
app/
  index.html  style.css  app.js  manifest.json  sw.js
  data/vocab.json  data/grammar.json
  icons/
scripts/          数据获取、构建与检查脚本
data/raw/         原始数据
```

## 数据来源与授权

- 单词与语法条目：[OpenJLPT](https://github.com/isantipov/openjlpt)，CC BY-SA 4.0
- 中文释义与例句：[5mdld/anki-jlpt-decks](https://github.com/5mdld/anki-jlpt-decks)，CC BY-NC 4.0
- 日中词典数据：[lxl66566/Japanese-Chinese-thesaurus](https://github.com/lxl66566/Japanese-Chinese-thesaurus)，The Unlicense
- 语法中文译文：由 AI 根据英文释义翻译生成，仅供参考。

本项目仅用于个人学习，不用于商业用途。
