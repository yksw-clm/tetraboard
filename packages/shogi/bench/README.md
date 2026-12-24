# 将棋のレート戦 CPU のベンチ

リポジトリのルートから実行する。

```sh
node packages/shogi/bench/rated-timing.ts
bun packages/shogi/bench/workerd-timing.ts shogi-rated-1-v1 --moves 30
node --expose-gc packages/shogi/bench/rated-memory.ts
node packages/shogi/bench/rated-match.ts A B 20 100 match.jsonl
node packages/shogi/bench/rated-match.ts E "$engine" 20 100 match-usi.jsonl
node packages/shogi/bench/usi-games.ts "$engine" 20 100 games.jsonl
node packages/shogi/bench/usi-book.ts "$engine" 10 0.001 analysis.jsonl
node packages/shogi/bench/tune-eval.ts games.jsonl
node packages/shogi/bench/build-book.ts analysis.jsonl
```

`engine` には USI のエンジンの設定を JSON で渡す。たとえば
`{"bin":"/path/to/engine","nodes":10000,"cwd":"/path/to/data","options":{"Threads":1}}`
の形で、`cwd` と `options` は省略できる。`options` は USI のオプション名と値の対応。
自己対局の序盤は 4,000 ノードで 5 候補、以降は指定のノード数で 1 候補を読む。
定跡用の読みは 5 候補を使い、到達確率の下限と最大手数で打ち切る。

- `rated-match.ts` は A〜E または USI の設定を 2 つ受け取り、局数と最初の種を指定する。種の偶奇で先後を交代し、JSONL にある同じ組み合わせと種の局を飛ばす。
- `rated-timing.ts` はレート戦 CPU の対局から 50 局面を取り、各段・各局面で空回し 1 回と計測 5 回を行う。平均・p95・最大の時間と、平均・最大の仕事を出す。
- `workerd-timing.ts` は Bun で Worker をバンドルし、Miniflare 上で初期局面の初回と 2 回目を同じ種で測る。その後、初期局面から両側を指定の段で指し、着手時間の平均と最大を出す。`--moves` の既定は 30。
- `rated-memory.ts` は GC 後の `heapUsed`、`arrayBuffers`、`external` と前回との差をバイトで出す。CPU の読み込み前後、定跡と重みの初回使用後、同じ中盤局面を各段で探索した後を測る。A の初回探索時に、全段で共有する置換表などの作業領域が確保される。末尾には Base64 からデコードした重みと定跡のデータ長を出す。定跡の `Map` などを含む実行時の増分は `after-book` で確認できる。
- `usi-games.ts` と `usi-book.ts` は、同じ設定と出力先で再実行すると続きから進む。設定を変えるときは出力先も変える。
- `tune-eval.ts` は入力ファイルをカンマ区切りで複数指定できる。後続の引数は出力先、点数の比重（既定 0.5）、学習の巡数（8）、局面数の上限（1,500,000）、初期重みの JSON。出力先の既定は `src/rated-cpu/weight-data.ts`。
- `build-book.ts` の後続の引数は出力先（既定は `src/rated-cpu/book-data.ts`）。残す手の幅と重みの温度は `usi-book.ts` と同じ（`usi.ts` の `bookMargin` と `BOOK_TEMPERATURE`）。
