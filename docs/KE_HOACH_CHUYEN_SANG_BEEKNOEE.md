# Kế hoạch chuyển AI của Nhom17 sang Beeknoee

## Mục tiêu

Chuyển toàn bộ tính năng AI của Nhom17 sang Beeknoee và gỡ tích hợp gọi trực tiếp Google Gemini. Backend dùng SDK `openai` đã có trong dự án để gọi Beeknoee. Cấu hình gồm một API key và một Model ID dùng chung cho các tính năng. Model được chọn là `bee/gemini-3.8-flash`, đi qua Beeknoee.

## 1. Xác nhận model và cấu hình

- Dùng Base URL `https://platform.beeknoee.com/api/v1` và gọi `POST /chat/completions` từ máy chủ. Thu hồi khóa đã chia sẻ, sử dụng khóa mới trong `.env.local` và cấu hình biến môi trường riêng trên máy chủ triển khai. [Hướng dẫn xác thực](https://platform.beeknoee.com/docs/authentication) · [Cấu hình Base URL](https://platform.beeknoee.com/docs/token-package-usage)
- Thử `bee/gemini-3.8-flash`, phiên bản tính phí theo lượt theo bậc token. Dùng dữ liệu mẫu để thử văn bản tiếng Việt, JSON hợp lệ cho câu hỏi và báo cáo, cùng một vòng hoàn chỉnh từ `tool_calls` đến câu trả lời sau khi nhận kết quả công cụ. [Danh sách model và giá](https://platform.beeknoee.com/text-embedding-models) · [Khả năng của API](https://platform.beeknoee.com/trust/profile)
- Đặt `BEEKNOEE_MODEL` bằng đúng Model ID được thử và xuất hiện trên gói token nếu có. Các ID khác nhau có thể tính phí vào ví thay vì gói. Đối chiếu mục **Usage** sau lượt thử để xác nhận model, số token và nguồn thanh toán. [Cách dùng gói token](https://platform.beeknoee.com/docs/token-package-usage) · [Theo dõi lượt gọi](https://platform.beeknoee.com/docs/api-usage)

Cấu hình Beeknoee dùng hai biến sau. Điền khóa mới trong `.env.local`, sau đó chạy `npm run test:beeknoee` để gửi một lượt thử và xem số token. Đối chiếu khoản phí trong **Dashboard → Usage**.

```dotenv
BEEKNOEE_API_KEY=""
BEEKNOEE_MODEL="bee/gemini-3.8-flash"
```

## 2. Thay các luồng gọi AI

1. **Tạo client phía server** trong `src/lib/ai-beeknoee.ts`. Cấu hình rõ `apiKey`, `baseURL` và model để SDK gửi mọi yêu cầu tới Beeknoee. Dùng chung xử lý timeout và lỗi theo mã từ API. Với `insufficient_balance`, lỗi khóa hoặc model sai, dừng lượt gọi và trả thông báo phù hợp. Giới hạn việc thử lại khi gặp lỗi tạm thời để tránh phát sinh thêm lượt tính phí. Log mã lỗi, model, thời gian và request ID khi có. Loại khóa, nội dung đề thi và dữ liệu học viên khỏi log. [Mã lỗi Beeknoee](https://platform.beeknoee.com/docs/error-handling)
2. **Chuyển các luồng sinh văn bản và JSON** sang client chung. Dùng JSON mode nếu model đã thử hỗ trợ. Với câu hỏi trắc nghiệm, có thể yêu cầu đối tượng `{ "questions": [...] }` từ model rồi bóc mảng để giữ hợp đồng của route. Kiểm tra JSON, số câu và phân bố độ khó trước khi gửi cho giáo viên xem trước.
3. **Chuyển trợ lý chat** sang định dạng Chat Completions. Chuyển khai báo công cụ hiện có sang JSON Schema, đọc `tool_calls`, xác thực tên và đối số theo vai trò rồi chuyển kết quả về với đúng `tool_call_id`. Giữ giới hạn bốn vòng gọi công cụ và nhánh truy vấn dữ liệu thật khi câu hỏi cần số liệu. Ánh xạ tin nhắn MongoDB từ `model` sang `assistant` khi gửi lịch sử cho Beeknoee để hội thoại cũ tiếp tục dùng được.

| Tính năng | Mã cần chuyển | Hành vi cần kiểm chứng |
| --- | --- | --- |
| Giáo viên sinh câu hỏi | `src/app/api/instructor/questions/generate-ai/route.ts` | Từ chủ đề hoặc văn bản tài liệu đã trích xuất, tạo 1–20 câu. Mỗi câu có bốn lựa chọn khác nhau, đúng một đáp án và có lời giải. Kiểm tra phân quyền chuyên môn và bước xem trước khi lưu. |
| Gợi ý tự luyện | `src/app/api/student/practice/hint/route.ts` | Gửi nội dung câu hỏi và chuyên đề, giữ bộ lọc lộ đáp án và gợi ý theo quy tắc. Chặn gợi ý trong phòng thi chính thức. |
| Phân tích cá nhân và lớp học | `src/lib/ai-analysis-service.ts`, được dùng bởi API phân tích và công cụ giáo viên | Giữ số liệu tính từ bài làm, định dạng báo cáo và phân tích theo quy tắc khi dịch vụ lỗi. Lượt có cache MongoDB được trả ngay, còn `force_refresh` yêu cầu phân tích lại qua Beeknoee. |
| Trợ lý học viên và giáo viên | `src/lib/ai-agent/gemini-client.ts`, `src/lib/ai-agent/agent-orchestrator.ts` | Kiểm tra trả lời nhiều lượt, gọi công cụ theo đúng vai trò, lấy số liệu thật và mở lại hội thoại cũ. Các công cụ tiếp tục truy vấn theo quyền của người đang đăng nhập. |

## 3. Dọn tích hợp cũ

- Xóa `src/lib/ai-gemini.ts` và thay `gemini-client.ts` bằng khai báo công cụ độc lập với SDK Google. Gỡ `@google/generative-ai` khỏi `package.json` và cập nhật `package-lock.json`.
- Thay các biến `GEMINI_*` trong `.env.example` và hướng dẫn triển khai bằng `BEEKNOEE_*`. Bỏ `OPENAI_API_KEY` mẫu vì client dùng khóa Beeknoee. Trong giao diện, dùng nhãn theo chức năng như **Trợ lý AI**, **Gợi ý AI**. Đồng bộ `source` của gợi ý và `provider` của sinh câu hỏi, cùng các chỗ đọc chúng.

## 4. Nghiệm thu và đưa vào sử dụng

- Chạy `npm run lint`, `npx tsc --noEmit` và `npm run build`. Rà `src/`, manifest, lockfile, biến môi trường mẫu và README để xác nhận đã bỏ SDK, biến cấu hình và lời gọi trực tiếp Google Gemini khỏi ứng dụng.
- Thử các luồng trong bảng bằng tài khoản học viên và giáo viên. Thêm mẫu JSON sai, lỗi `402`, `429` và timeout bằng phản hồi giả lập. Kiểm tra báo cáo cũ và hội thoại cũ đọc được từ MongoDB, đồng thời xác nhận cache hit tiêu thụ 0 lượt gọi Beeknoee.
- Triển khai thử với `BEEKNOEE_API_KEY` và `BEEKNOEE_MODEL`. Gọi một lượt cho mỗi nhóm tính năng, riêng chat kiểm tra cả hai vai trò. Đối chiếu số lượt gọi, thời gian và chi phí trong **Usage** trước khi bật cho cả nhóm. [Theo dõi lượt gọi](https://platform.beeknoee.com/docs/api-usage)
