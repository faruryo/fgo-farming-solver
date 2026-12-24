# Claude Code Context

## 📋 Project Overview
Refer to [AGENTS.md](./AGENTS.md) for shared project context, stack details, and key commands.

画面に何を出すか、どう並べるか、どう呼ぶかを決める前に、[openspec/config.yaml](./openspec/config.yaml) の `context`（誰の、何の判断を助けるか）を読む。

## 🤖 Implementation Strategy
実装にあたってはトークンを節約するためにOpus/Sonnetを適切にサブエージェントとして切り出して実行し、このメインセッション(Fable 5)は設計と監査、レビューに専念してください。実装難易度が特に高いところはこのセッションでやってよいです。
