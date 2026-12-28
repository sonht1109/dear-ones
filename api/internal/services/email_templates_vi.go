package services

// emailTemplatesVI has the same templates and values as emailTemplates, in Vietnamese.
const emailTemplatesVI = `
{{define "verify_email_subject"}}Xác minh email của bạn — {{index . "app_name"}}{{end}}
{{define "verify_email_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Chào mừng bạn đến với {{index . "app_name"}}</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Vui lòng xác minh địa chỉ email để hoàn tất việc tạo tài khoản.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "verify_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Xác minh địa chỉ email</a>
  </div>
  <p style="color:#888;font-size:13px;">Liên kết này hết hạn sau 24 giờ. Nếu bạn không tạo tài khoản, bạn có thể bỏ qua email này.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "checkin_reminder1_subject"}}Đã đến lúc điểm danh — {{index . "app_name"}}{{end}}
{{define "checkin_reminder1_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Đã đến lúc điểm danh</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn còn <strong>{{index . "time_left"}}</strong> để điểm danh lần tới. Hãy dành chút thời gian để xác nhận rằng bạn vẫn ổn.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Điểm danh ngay</a>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "checkin_reminder2_subject"}}Sắp đến hạn điểm danh — {{index . "app_name"}}{{end}}
{{define "checkin_reminder2_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Sắp đến hạn điểm danh của bạn</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn còn <strong>{{index . "hours_left"}} giờ</strong> để điểm danh trước khi các két của bạn được đưa vào hàng chờ chuyển giao.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Điểm danh ngay</a>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "checkin_final_warning_subject"}}Nhắc nhở cuối cùng — hãy điểm danh ngay{{end}}
{{define "checkin_final_warning_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);border-left:4px solid #f59e0b;">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Cơ hội cuối cùng để điểm danh</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Hạn điểm danh của bạn sắp hết. Nếu bạn không điểm danh sớm, các két của bạn sẽ được đưa vào hàng chờ chuyển giao cho người nhận.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#f59e0b;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Tôi vẫn ổn — Điểm danh ngay</a>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "switch_triggered_subject"}}Các két của bạn đang chờ chuyển giao — {{index . "app_name"}}{{end}}
{{define "switch_triggered_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Nếu bạn đang đọc email này, hãy cho chúng tôi biết bạn vẫn ổn.</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn đã quá hạn điểm danh và các két của bạn đang chờ chuyển giao cho người nhận. Việc chuyển giao sẽ bắt đầu lúc <strong>{{index . "abort_deadline"}}</strong>, trừ khi bạn hủy ngay bây giờ.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "abort_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Tôi vẫn ổn — Hủy chuyển giao</a>
  </div>
  <p style="color:#888;font-size:13px;">Nếu bạn không hủy, người nhận sẽ được quyền mở các két theo thiết lập của bạn.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "trigger_aborted_subject"}}Đã hủy chuyển giao — mọi thứ đều ổn{{end}}
{{define "trigger_aborted_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Đã hủy chuyển giao — mọi thứ đều ổn</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn đã hủy việc chuyển giao két. Thời hạn điểm danh đã được tính lại từ đầu. Hãy nhớ điểm danh đều đặn để điều này không lặp lại.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "forgot_password_subject"}}Đặt lại mật khẩu — {{index . "app_name"}}{{end}}
{{define "forgot_password_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Đặt lại mật khẩu</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chúng tôi nhận được yêu cầu đặt lại mật khẩu {{index . "app_name"}} của bạn. Nhấn nút bên dưới để chọn mật khẩu mới.</p>
  <div style="background:#fefce8;border-left:4px solid #ca8a04;border-radius:6px;padding:14px 18px;margin:20px 0;">
    <p style="color:#854d0e;font-size:13px;margin:0;line-height:1.5;"><strong>Quan trọng:</strong> Mật khẩu mới không mở được các két hiện có. Sau khi đặt lại, bạn cần khóa khôi phục gồm 24 từ để mở chúng. Khóa truy cập của người nhận không thay đổi.</p>
  </div>
  <div style="text-align:center;margin:28px 0;">
    <a href="{{index . "reset_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Đặt lại mật khẩu</a>
  </div>
  <p style="color:#888;font-size:13px;">Liên kết này hết hạn sau 1 giờ. Nếu bạn không yêu cầu đặt lại mật khẩu, bạn có thể bỏ qua email này.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "recover_account_subject"}}Khôi phục tài khoản — {{index . "app_name"}}{{end}}
{{define "recover_account_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Khôi phục tài khoản</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chúng tôi nhận được yêu cầu khôi phục tài khoản {{index . "app_name"}} của bạn. Hãy chuẩn bị sẵn khóa khôi phục gồm 24 từ, sau đó nhấn nút bên dưới để chọn mật khẩu mới.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "recover_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Khôi phục tài khoản</a>
  </div>
  <p style="color:#888;font-size:13px;">Liên kết này hết hạn sau 24 giờ. Chúng tôi không bao giờ hỏi khóa khôi phục của bạn qua email. Nếu bạn không yêu cầu việc này, bạn có thể bỏ qua email này.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "beneficiary_added_subject"}}Bạn đã được thêm làm người nhận{{end}}
{{define "beneficiary_added_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Bạn đã được chọn làm người nhận</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "beneficiary_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;"><strong>{{index . "owner_name"}}</strong> đã chọn bạn làm người nhận trong {{index . "app_name"}}. Điều này có nghĩa là {{index . "owner_name"}} muốn chia sẻ với bạn một số thông tin quan trọng, phòng khi không thể tự mình làm điều đó.</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Hiện tại bạn không cần làm gì. Khi thời điểm đó đến, bạn sẽ nhận được email có liên kết bảo mật để mở những thông tin đã được chuẩn bị cho bạn.</p>
  <div style="background:#eff6ff;border-left:4px solid #3b82f6;border-radius:6px;padding:16px 20px;margin:24px 0;">
    <p style="color:#1e3a5f;font-size:14px;font-weight:600;margin:0 0 6px 0;">Một điều quan trọng cần biết</p>
    <p style="color:#1e3a5f;font-size:14px;line-height:1.6;margin:0;">{{index . "owner_name"}} sẽ đưa cho bạn một <strong>khóa truy cập</strong> riêng — vài từ dùng để mở két. Hãy cất khóa ở nơi an toàn, ví dụ trong phong bì dán kín hoặc ghi chú bảo mật. <strong>Không có khóa này thì không thể mở két.</strong> Nếu bạn chưa nhận được, hãy hỏi trực tiếp {{index . "owner_name"}}.</p>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "beneficiary_delivery_subject"}}{{index . "owner_name"}} có điều gửi lại cho bạn{{end}}
{{define "beneficiary_delivery_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">{{index . "owner_name"}} có điều gửi lại cho bạn</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "beneficiary_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">{{index . "owner_name"}} muốn bạn được mở chiếc két bảo mật này. Nhấn nút bên dưới để mở.</p>
  <div style="background:#fefce8;border-left:4px solid #ca8a04;border-radius:6px;padding:16px 20px;margin:24px 0;">
    <p style="color:#854d0e;font-size:14px;font-weight:600;margin:0 0 6px 0;">Bạn sẽ cần khóa truy cập</p>
    <p style="color:#92400e;font-size:14px;line-height:1.6;margin:0;">Để mở két, bạn cần nhập khóa truy cập riêng mà {{index . "owner_name"}} đã đưa cho bạn. Hãy tìm khóa trước khi nhấn nút — đó là những từ đã được trao riêng cho bạn. Không có khóa này thì không thể mở két.</p>
  </div>
  <p style="color:#888;font-size:13px;font-style:italic;">Liên kết này dành riêng cho bạn và hết hạn vào ngày {{index . "expires_at"}}.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "portal_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Mở két</a>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#888;font-size:12px;text-align:center;">{{index . "app_name"}} là công cụ cá nhân để chia sẻ thông tin với người thân.<br>Công cụ này không thay thế di chúc hợp pháp hoặc kế hoạch thừa kế.</p>
</div></body></html>
{{end}}

{{define "beneficiary_locked_tier_subject"}}Có một két dành cho bạn — nhưng chưa mở được lúc này{{end}}
{{define "beneficiary_locked_tier_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Bạn đang trong danh sách chờ</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "beneficiary_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">{{index . "owner_name"}} để lại cho bạn quyền mở két, nhưng quyền này được trao theo từng bậc. Một người khác được mở trước — nếu người đó không mở trong vòng {{index . "window_days"}} ngày, sẽ đến lượt bạn.</p>
  <div style="background:#f0f9ff;border-left:4px solid #3b82f6;border-radius:6px;padding:16px 20px;margin:24px 0;">
    <p style="color:#1e40af;font-size:14px;font-weight:600;margin:0 0 6px 0;">Hiện tại bạn không cần làm gì</p>
    <p style="color:#1e3a8a;font-size:14px;line-height:1.6;margin:0;">Khi đến lượt, bạn sẽ nhận được một email khác có liên kết riêng. Hãy giữ khóa truy cập mà {{index . "owner_name"}} đã đưa cho bạn ở nơi an toàn.</p>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "trusted_contact_triggered_subject"}}Thông báo về {{index . "owner_name"}}{{end}}
{{define "trusted_contact_triggered_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Thông báo về {{index . "owner_name"}}</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "contact_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">{{index . "owner_name"}} đã chọn bạn làm người tin cậy trong {{index . "app_name"}}. {{index . "owner_name"}} đã quá hạn điểm danh và các két đang chờ chuyển giao. Bạn nên liên lạc với {{index . "owner_name"}}.</p>
  {{if index . "abort_url"}}<p style="color:#555;font-size:15px;line-height:1.6;">Nếu bạn biết {{index . "owner_name"}} vẫn an toàn và đây chỉ là báo động nhầm, bạn có thể hủy việc chuyển giao thay cho {{index . "owner_name"}}:</p>
  <p style="text-align:center;margin:28px 0;"><a href="{{index . "abort_url"}}" style="display:inline-block;background:#e07b39;color:#fff;font-size:15px;font-weight:600;padding:12px 28px;border-radius:8px;text-decoration:none;">Hủy chuyển giao</a></p>
  <p style="color:#888;font-size:13px;">Liên kết này chỉ dùng được một lần và hết hạn khi hết thời gian chờ hủy.</p>{{end}}
  <p style="color:#888;font-size:13px;">Đây là thông báo tự động. Bạn không được cấp quyền xem nội dung của két nào.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "trusted_contact_final_warning_subject"}}Bạn nên hỏi thăm {{index . "owner_name"}}{{end}}
{{define "trusted_contact_final_warning_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Bạn nên liên lạc với {{index . "owner_name"}}</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "contact_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">{{index . "owner_name"}} đã chọn bạn làm người tin cậy và muốn bạn được báo khi sắp đến hạn điểm danh. Thời hạn đó sắp hết — bạn nên liên lạc với {{index . "owner_name"}}.</p>
  <p style="color:#888;font-size:13px;">Đây là thông báo tự động. Bạn không được cấp quyền xem nội dung của két nào.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "beneficiary_access_link_subject"}}Liên kết của bạn — xem thông tin người nhận{{end}}
{{define "beneficiary_access_link_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Xem thông tin người nhận</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn đã yêu cầu liên kết để xem thông tin người nhận trong {{index . "app_name"}}. Nhấn nút bên dưới để xem ai đã chọn bạn làm người nhận.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "link"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Xem thông tin của tôi</a>
  </div>
  <p style="color:#888;font-size:13px;">Liên kết này hết hạn sau 30 phút và chỉ dùng được một lần. Nếu bạn không yêu cầu việc này, bạn có thể bỏ qua email này.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "email_change_verify_subject"}}Xác nhận địa chỉ email mới — {{index . "app_name"}}{{end}}
{{define "email_change_verify_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Xác nhận email mới</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn đã yêu cầu đổi email của tài khoản {{index . "app_name"}} thành <strong>{{index . "new_email"}}</strong>. Nhấn nút bên dưới để xác nhận.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "confirm_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Xác nhận email mới</a>
  </div>
  <p style="color:#888;font-size:13px;">Liên kết này hết hạn sau 24 giờ. Nếu bạn không yêu cầu thay đổi này, bạn có thể bỏ qua email này — email hiện tại của bạn vẫn được giữ nguyên.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "email_change_notice_subject"}}Địa chỉ email {{index . "app_name"}} của bạn đang được thay đổi{{end}}
{{define "email_change_notice_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Yêu cầu đổi email</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Có yêu cầu đổi địa chỉ email của tài khoản {{index . "app_name"}} của bạn thành <strong>{{index . "new_email"}}</strong>.</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Nếu chính bạn đã yêu cầu, bạn không cần làm gì. Nếu không phải bạn, hãy đăng nhập ngay và đổi mật khẩu.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "invite_code_subject"}}Bạn được mời tham gia {{index . "app_name"}}{{end}}
{{define "invite_code_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Bạn được mời tham gia {{index . "app_name"}}</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Quản trị viên đã mời bạn tạo tài khoản. Hãy dùng mã bên dưới hoặc nhấn nút để bắt đầu.</p>
  <div style="background:#f5f9ff;border:1px solid #dbeafe;border-radius:8px;padding:20px;margin:24px 0;text-align:center;">
    <p style="color:#888;font-size:12px;margin:0 0 6px;">Mã mời của bạn</p>
    <code style="color:#1e40af;font-size:20px;font-weight:600;letter-spacing:0.05em;">{{index . "invite_code"}}</code>
  </div>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "register_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Tạo tài khoản</a>
  </div>
  <p style="color:#888;font-size:13px;">Lời mời này hết hạn vào ngày {{index . "expires_at"}}. Nếu bạn không chờ lời mời này, bạn có thể bỏ qua email.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "checkin_grace_subject"}}Thời hạn điểm danh đã được tính lại — {{index . "app_name"}}{{end}}
{{define "checkin_grace_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);border-left:4px solid #6b7280;">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Thời hạn điểm danh đã được tính lại</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">{{index . "app_name"}} đã ngừng hoạt động một thời gian và hạn điểm danh của bạn đã trôi qua trong lúc đó. Thời hạn đã được tự động tính lại — bạn không cần làm gì.</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn cần điểm danh lần tới trong vòng <strong>{{index . "interval"}}</strong>.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "dashboard_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Mở trang tổng quan</a>
  </div>
  <p style="color:#aaa;font-size:13px;line-height:1.6;">Nếu bạn cho rằng email này được gửi nhầm hoặc lo ngại về tài khoản, hãy đăng nhập và kiểm tra thiết lập điểm danh.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "access_request_subject"}}Yêu cầu truy cập mới — {{index . "app_name"}}{{end}}
{{define "access_request_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);border-left:4px solid #3b82f6;">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Yêu cầu truy cập mới</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Có người yêu cầu được truy cập <strong>{{index . "app_name"}}</strong>.</p>
  <table style="width:100%;margin:24px 0;border-collapse:collapse;">
    <tr><td style="padding:8px 0;color:#888;font-size:13px;width:80px;">Tên</td><td style="padding:8px 0;color:#1e1e1e;font-size:14px;">{{index . "name"}}</td></tr>
    <tr><td style="padding:8px 0;color:#888;font-size:13px;">Email</td><td style="padding:8px 0;color:#1e1e1e;font-size:14px;">{{index . "email"}}</td></tr>
    <tr><td style="padding:8px 0;color:#888;font-size:13px;vertical-align:top;">Lời nhắn</td><td style="padding:8px 0;color:#1e1e1e;font-size:14px;">{{index . "message"}}</td></tr>
  </table>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "test_email_subject"}}Email thử — {{index . "app_name"}}{{end}}
{{define "test_email_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;margin-bottom:8px;">Kiểm tra SMTP — {{index . "app_name"}}</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Cấu hình email của bạn hoạt động tốt. Đây là email thử được gửi từ trang quản trị.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "test_checkin_reminder1_subject"}}[THỬ] Đã đến lúc điểm danh — {{index . "app_name"}}{{end}}
{{define "test_checkin_reminder1_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin-bottom:24px;">
    <p style="color:#92400e;font-size:13px;font-weight:600;margin:0;">THỬ — Đây là email mô phỏng. Không có hành động nào được thực hiện và không người nhận nào được thông báo.</p>
  </div>
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Đã đến lúc điểm danh</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn còn <strong>{{index . "time_left"}}</strong> để điểm danh lần tới. Hãy dành chút thời gian để xác nhận rằng bạn vẫn ổn.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Điểm danh ngay</a>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "test_checkin_reminder2_subject"}}[THỬ] Sắp đến hạn điểm danh — {{index . "app_name"}}{{end}}
{{define "test_checkin_reminder2_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin-bottom:24px;">
    <p style="color:#92400e;font-size:13px;font-weight:600;margin:0;">THỬ — Đây là email mô phỏng. Không có hành động nào được thực hiện và không người nhận nào được thông báo.</p>
  </div>
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Sắp đến hạn điểm danh của bạn</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn còn <strong>{{index . "hours_left"}} giờ</strong> để điểm danh trước khi các két của bạn được đưa vào hàng chờ chuyển giao.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Điểm danh ngay</a>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "test_checkin_final_warning_subject"}}[THỬ] Nhắc nhở cuối cùng — hãy điểm danh ngay{{end}}
{{define "test_checkin_final_warning_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);border-left:4px solid #f59e0b;">
  <div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin-bottom:24px;">
    <p style="color:#92400e;font-size:13px;font-weight:600;margin:0;">THỬ — Đây là email mô phỏng. Không có hành động nào được thực hiện và không người nhận nào được thông báo.</p>
  </div>
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Cơ hội cuối cùng để điểm danh</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Hạn điểm danh của bạn sắp hết. Nếu bạn không điểm danh sớm, các két của bạn sẽ được đưa vào hàng chờ chuyển giao cho người nhận.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#f59e0b;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Tôi vẫn ổn — Điểm danh ngay</a>
  </div>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "test_switch_triggered_subject"}}[THỬ] Các két của bạn đang chờ chuyển giao — {{index . "app_name"}}{{end}}
{{define "test_switch_triggered_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin-bottom:24px;">
    <p style="color:#92400e;font-size:13px;font-weight:600;margin:0;">THỬ — Đây là email mô phỏng. Không có hành động nào được thực hiện và không người nhận nào được thông báo.</p>
  </div>
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Nếu bạn đang đọc email này, hãy cho chúng tôi biết bạn vẫn ổn.</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn đã quá hạn điểm danh và các két của bạn đang chờ chuyển giao cho người nhận. Việc chuyển giao sẽ bắt đầu lúc <strong>{{index . "abort_deadline"}}</strong>, trừ khi bạn hủy ngay bây giờ.</p>
  <div style="text-align:center;margin:32px 0;">
    <a href="{{index . "abort_url"}}" style="background:#3b82f6;color:#fff;text-decoration:none;padding:14px 32px;border-radius:8px;font-size:15px;font-weight:500;display:inline-block;">Tôi vẫn ổn — Hủy chuyển giao</a>
  </div>
  <p style="color:#888;font-size:13px;">Nếu bạn không hủy, người nhận sẽ được quyền mở các két theo thiết lập của bạn.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}

{{define "test_trigger_aborted_subject"}}[THỬ] Đã hủy chuyển giao — mọi thứ đều ổn{{end}}
{{define "test_trigger_aborted_body"}}
<!DOCTYPE html><html lang="vi"><body style="font-family:Inter,sans-serif;background:#F9F8F6;padding:40px 0;">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:40px;box-shadow:0 1px 4px rgba(0,0,0,.06);">
  <div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin-bottom:24px;">
    <p style="color:#92400e;font-size:13px;font-weight:600;margin:0;">THỬ — Đây là email mô phỏng. Không có hành động nào được thực hiện và không người nhận nào được thông báo.</p>
  </div>
  <h1 style="color:#1e1e1e;font-size:22px;font-weight:600;">Đã hủy chuyển giao — mọi thứ đều ổn</h1>
  <p style="color:#555;font-size:15px;line-height:1.6;">Chào {{index . "display_name"}},</p>
  <p style="color:#555;font-size:15px;line-height:1.6;">Bạn đã hủy việc chuyển giao két. Thời hạn điểm danh đã được tính lại từ đầu. Hãy nhớ điểm danh đều đặn để điều này không lặp lại.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0;">
  <p style="color:#aaa;font-size:12px;text-align:center;">{{index . "app_name"}}</p>
</div></body></html>
{{end}}
`
