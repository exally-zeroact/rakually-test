# 倉庫へ 流した 記録（★repo と 倉庫が ずれない為・2026-10-14〜★）

流す 時は 必ず 道具が ここに 書く（★流す 前に「試み」・流した 後に 結果★＝途中で 落ちても 試みた 事は 残る）。
md5 は 関数の 本体（prosrc）。性質＝持ち主/definer/search_path 等/volatile/権限/戻り/言語/引数。

| いつ（UTC） | 倉庫 | 段 | 物 | 前の md5 | 後の md5 | 引き金（前→後） | 性質 | 流した 文の md5 | 道具の commit | 結果 |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-10-19T15:02:05.218Z | test | 流す（試み） | public.meisai_verify | d2761d6779caf29f124adab480cf8d9c | — | — | oid=17571;owner=postgres;secdef=true;config=search_path=public, extensions;vol=v;acl={=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres};ret=jsonb;lang=plpgsql;args=p_token uuid, p_pw text | 92eafdeac2fa295ba97184ff0c32cff5 | 2f2ad5a2e786 | 試み |
| 2026-10-19T15:02:07.100Z | test | 流す | public.meisai_verify | d2761d6779caf29f124adab480cf8d9c | 3b0b1f37d5dac22744c88db742e1369a | — | 同じ | 92eafdeac2fa295ba97184ff0c32cff5 | 2f2ad5a2e786 | OK |
| 2026-10-19T19:40:28.885Z | honban | 流す（試み） | public.meisai_verify | d2761d6779caf29f124adab480cf8d9c | — | — | oid=18606;owner=postgres;secdef=true;config=search_path=public, extensions;vol=v;acl={=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres};ret=jsonb;lang=plpgsql;args=p_token uuid, p_pw text | 92eafdeac2fa295ba97184ff0c32cff5 | 2f2ad5a2e786 | 試み |
| 2026-10-19T19:40:30.571Z | honban | 流す | public.meisai_verify | d2761d6779caf29f124adab480cf8d9c | 3b0b1f37d5dac22744c88db742e1369a | — | 同じ | 92eafdeac2fa295ba97184ff0c32cff5 | 2f2ad5a2e786 | OK |
| 2026-10-29T15:40:12.083Z | test | 流す（試み） | kyuyo.pay_invoices_freeze | fb3e567157ede478ace0030f5f3c0be7 | — | 1→? | oid=19347;owner=postgres;secdef=false;config=;vol=v;acl=;ret=trigger;lang=plpgsql;nargs=0 | 3e117cef413ec73f182bb4af50f186f0 | 0960fe605af2 | 試み |
| 2026-10-29T15:40:13.619Z | test | 流す | kyuyo.pay_invoices_freeze | fb3e567157ede478ace0030f5f3c0be7 | 1dd05a5792ce3cd28460ea2919144644 | 1→1 | 同じ | 3e117cef413ec73f182bb4af50f186f0 | 0960fe605af2 | OK |
| 2026-10-29T21:59:51.155Z | honban | 流す（試み） | kyuyo.pay_invoices_freeze | fb3e567157ede478ace0030f5f3c0be7 | — | 1→? | oid=20674;owner=postgres;secdef=false;config=;vol=v;acl=;ret=trigger;lang=plpgsql;nargs=0 | 3e117cef413ec73f182bb4af50f186f0 | 0960fe605af2 | 試み |
| 2026-10-29T21:59:52.815Z | honban | 流す | kyuyo.pay_invoices_freeze | fb3e567157ede478ace0030f5f3c0be7 | 1dd05a5792ce3cd28460ea2919144644 | 1→1 | 同じ | 3e117cef413ec73f182bb4af50f186f0 | 0960fe605af2 | OK |
| 2026-11-20T04:08:11.264Z | test | 流す（試み） | kyuyo.pay_rireki 一式 | 無し | — | 0→? | 表0・引き金0/0・policy0/0 | 866cd8aa4f8f5ae423f72338060834e6 | 4aed77ab360b | 試み |
| 2026-11-20T04:08:12.837Z | test | 流す | kyuyo.pay_rireki 一式 | 無し | 49daa4b89ab28108135c8deea7f91c19 | 0→6 | 表1・引き金6/6・policy1/1 | 866cd8aa4f8f5ae423f72338060834e6 | 4aed77ab360b | OK |
| 2026-12-25T10:26:26.168Z | test | 流す（試み） | public.meisai_kaku | 無し | — | — | 0本 | 6b3605c46fffd0d49edc863534dbd781 | 100caf7a | 試み |
| 2026-12-25T10:26:27.693Z | test | 流す | public.meisai_kaku | 無し | 4713e280be3fa40d4a42c3bab0ebc5b8 | — | secdef=false;search_path="";acl={postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} | 6b3605c46fffd0d49edc863534dbd781 | 100caf7a | OK |
