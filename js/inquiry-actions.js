// 문의 보내기 (docs/문의). user-actions.js가 불러서 쓴다.

import { inquiryFailedNotice } from './notices.js';
import { Rejected, Unconfirmed } from './server-api.js';

export function createInquiryActions({ api, widget, newId, refresh, showUpdateRequired }) {
  let isSending = false;
  // 앞에서 보낸 내용과 요청 ID. 보내지 못한 내용을 그대로 다시 보내면 같은 요청 ID를 써서 이슈가 두 개 생기지 않게 한다 (Q-7).
  let last = null;

  return {
    async sendInquiry(text) {
      if (isSending || text === '') return;
      isSending = true;
      if (last?.text !== text) last = { text, requestId: newId() };
      widget.showSending();
      try {
        const { issueUrl } = await api.current().sendInquiry(last.requestId, text);
        last = null;
        widget.showSent(issueUrl);
      } catch (error) {
        if (error.code === 'update_required') {
          widget.showWriting();
          showUpdateRequired();
        } else if (error.code === 'login_expired') {
          widget.showWriting();
          await refresh(); // 로그인이 풀린 것을 화면에 보여주면 문의 창도 로그인 안내로 바뀐다
        } else {
          if (!(error instanceof Rejected) && !(error instanceof Unconfirmed)) console.error(error);
          widget.showFailure(inquiryFailedNotice(error));
        }
      } finally {
        isSending = false;
      }
    },
  };
}
