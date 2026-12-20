import type { ReactNode, Ref } from 'react';
import type { HubIn, HubOut } from '@/lib/chat';

// iOS（ChatWeb.tsx：WebView）と Web（ChatWeb.web.tsx：iframe）で共通
export type ChatWebHandle = {
  // 画面（Strata UI）へ送る。ready 前は溜めて、ready になったら順に送る
  post: (msg: HubOut) => void;
};

export type ChatWebProps = {
  ref?: Ref<ChatWebHandle>;
  // 画面から届いたメッセージ（自分の channel・v を検証済み）。ready もここに来る
  onMessage: (msg: HubIn) => void;
  // 文書の読み込みが始まった（再読み込みを含む。ready でなくなる）
  onReset?: () => void;
  // ready になるまで（失敗の表示が出ていない間）重ねて出す読み込み表示
  placeholder?: ReactNode;
};
