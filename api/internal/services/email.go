package services

import (
	"bytes"
	"context"
	"fmt"
	"html"
	"html/template"
	"log"
	"maps"
	"strconv"
	"strings"
	"time"

	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	mail "github.com/wneessen/go-mail"
)

type EmailService struct {
	cfg       *config.Config
	repos     *repository.Repos
	templates map[string]*template.Template // by language
	transport func(smtpSettings, *mail.Msg) error
}

func NewEmailService(cfg *config.Config, repos *repository.Repos) *EmailService {
	return &EmailService{
		cfg:   cfg,
		repos: repos,
		templates: map[string]*template.Template{
			"en": parseEmails("en", emailTemplates),
			"vi": parseEmails("vi", emailTemplatesVI),
		},
		transport: sendBySMTP,
	}
}

func parseEmails(lang, source string) *template.Template {
	layout := `{{define "lang"}}` + lang + `{{end}}` + emailLayout
	return template.Must(template.New("").Parse(layout + source))
}

type smtpSettings struct {
	host, user, pass, tls, from string
	port                        int
}

// smtpSettings returns the server from the admin panel if it has a host, or else the one from the environment.
// It never mixes the two, so that a password does not go to a different server.
func (s *EmailService) smtpSettings(ctx context.Context) smtpSettings {
	env := smtpSettings{
		host: s.cfg.SMTPHost, port: s.cfg.SMTPPort, user: s.cfg.SMTPUser,
		pass: s.cfg.SMTPPass, tls: s.cfg.SMTPTLS, from: s.cfg.SMTPFrom,
	}
	host := getConfigVal(ctx, s.repos, "smtp_host_override", "")
	if host == "" {
		return env
	}
	panel := smtpSettings{
		host: host,
		user: getConfigVal(ctx, s.repos, "smtp_user_override", ""),
		pass: getSecretConfig(ctx, s.repos, s.cfg, "smtp_pass_override", ""),
		tls:  getConfigVal(ctx, s.repos, "smtp_tls_override", "starttls"),
		from: getConfigVal(ctx, s.repos, "smtp_from_override", env.from),
	}
	port, err := strconv.Atoi(getConfigVal(ctx, s.repos, "smtp_port_override", ""))
	if err != nil {
		port = map[string]int{"tls": 465, "none": 25}[panel.tls]
		if port == 0 {
			port = 587
		}
	}
	panel.port = port
	return panel
}

// Send sends an email synchronously, and saves the result in the email history.
func (s *EmailService) Send(toEmail, lang, templateName string, data map[string]string) error {
	err := s.send(toEmail, lang, templateName, data)
	s.saveResult(toEmail, templateName, err)
	return err
}

// saveResult only logs an error. If it returned the error, the caller would send the same email again.
func (s *EmailService) saveResult(toEmail, templateName string, sendErr error) {
	entry := &models.EmailHistoryEntry{ToEmail: toEmail, TemplateName: templateName, Status: "sent"}
	if sendErr != nil {
		entry.Status = "failed"
		text := []rune(strings.ToValidUTF8(sendErr.Error(), ""))
		entry.ErrorMessage = string(text[:min(len(text), 500)])
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := s.repos.EmailHistory.Create(ctx, entry); err != nil {
		log.Printf("email history: could not save %s: %v", templateName, err)
	}
}

func (s *EmailService) send(toEmail, lang, templateName string, data map[string]string) error {
	lang = languageOr(lang)
	subject, body, err := s.render(lang, templateName, data)
	if err != nil && lang != defaultLanguage {
		// An email in English is better than no email.
		log.Printf("email: could not render %s in %s: %v", templateName, lang, err)
		subject, body, err = s.render(defaultLanguage, templateName, data)
	}
	if err != nil {
		return fmt.Errorf("rendering template %s: %w", templateName, err)
	}
	smtp := s.smtpSettings(context.Background())

	msg := mail.NewMsg()
	if err := msg.FromFormat(s.cfg.SMTPFromName, smtp.from); err != nil {
		return err
	}
	if err := msg.To(toEmail); err != nil {
		return err
	}
	msg.Subject(subject)
	msg.SetBodyString(mail.TypeTextHTML, body)
	return s.transport(smtp, msg)
}

func sendBySMTP(smtp smtpSettings, msg *mail.Msg) error {
	opts := []mail.Option{mail.WithPort(smtp.port), mail.WithTimeout(15 * time.Second)}
	switch smtp.tls {
	case "tls":
		opts = append(opts, mail.WithSSL())
	case "none":
		opts = append(opts, mail.WithTLSPolicy(mail.NoTLS))
	default:
		opts = append(opts, mail.WithTLSPolicy(mail.TLSMandatory))
	}
	if smtp.user != "" {
		opts = append(opts, mail.WithSMTPAuth(mail.SMTPAuthPlain), mail.WithUsername(smtp.user), mail.WithPassword(smtp.pass))
	}

	client, err := mail.NewClient(smtp.host, opts...)
	if err != nil {
		return fmt.Errorf("creating mail client: %w", err)
	}
	return client.DialAndSend(msg)
}

// SendAsync sends an email in a goroutine, logging errors.
func (s *EmailService) SendAsync(ctx context.Context, toEmail, lang, templateName string, data map[string]string) {
	go func() {
		if err := s.Send(toEmail, lang, templateName, data); err != nil {
			log.Printf("email: could not send %s: %v", templateName, err)
		} else {
			log.Printf("email: sent %s", templateName)
		}
	}()
}

func (s *EmailService) render(lang, templateName string, data map[string]string) (subject, body string, err error) {
	templates := s.templates[lang]
	values := maps.Clone(data)
	for key, value := range values {
		if key == "link" || strings.HasSuffix(key, "_url") {
			values[key] = linkWithLanguage(value, lang)
		}
	}

	// Get subject
	var subjectBuf bytes.Buffer
	if err = templates.ExecuteTemplate(&subjectBuf, templateName+"_subject", values); err != nil {
		return "", "", err
	}
	// The template escapes names for HTML, but a subject is plain text on one line.
	subject = strings.Join(strings.Fields(html.UnescapeString(subjectBuf.String())), " ")

	// Get body
	var bodyBuf bytes.Buffer
	if err = templates.ExecuteTemplate(&bodyBuf, templateName+"_body", values); err != nil {
		return "", "", err
	}
	body = bodyBuf.String()

	return subject, body, nil
}

// emailTemplates contains all transactional email templates in English. Change emailTemplatesVI too.
// Each template has a _subject and _body variant.
const emailTemplates = `
{{define "verify_email_subject"}}Verify your email — {{index . "app_name"}}{{end}}
{{define "verify_email_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Welcome to {{index . "app_name"}}</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Please verify your email address to finish setting up your account.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "verify_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Verify Email Address</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link expires in 24 hours. If you didn't create an account, you can ignore this email.</p>
{{template "bottom"}}
{{end}}

{{define "checkin_reminder1_subject"}}Time for your check-in — {{index . "app_name"}}{{end}}
{{define "checkin_reminder1_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Time for your check-in</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your next check-in is due in <strong>{{index . "time_left"}}</strong>. Take a moment to let your vault know you're okay.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Check In Now</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "checkin_reminder2_subject"}}Check-in due soon — {{index . "app_name"}}{{end}}
{{define "checkin_reminder2_body"}}
{{template "top_soon" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Your check-in is due soon</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">You have <strong>{{index . "hours_left"}} hours</strong> left to check in before your vaults are queued for delivery.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Check In Now</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "checkin_final_warning_subject"}}Final reminder — check in now{{end}}
{{define "checkin_final_warning_body"}}
{{template "top_soon" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Last chance to check in</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your check-in deadline is almost here. If you don't check in soon, your vaults will be queued for delivery to your beneficiaries.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">I'm Okay — Check In Now</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "switch_triggered_subject"}}Your vaults are queued for delivery — {{index . "app_name"}}{{end}}
{{define "switch_triggered_body"}}
{{template "top_alarm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">If you're reading this, please let us know you're okay.</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your check-in deadline passed and your vaults have been queued for delivery to your beneficiaries. Delivery will begin on <strong>{{index . "abort_deadline"}}</strong> unless you cancel it now.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "abort_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">I'm Okay — Cancel Delivery</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">If you do not cancel, your beneficiaries will receive access to your vaults as you configured.</p>
{{template "bottom"}}
{{end}}

{{define "trigger_aborted_subject"}}Delivery cancelled — you're all set{{end}}
{{define "trigger_aborted_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Delivery cancelled — you're all set</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">You've successfully cancelled the vault delivery. Your check-in timer has been reset. Remember to check in regularly so this doesn't happen again.</p>
{{template "bottom"}}
{{end}}

{{define "forgot_password_subject"}}Reset your password — {{index . "app_name"}}{{end}}
{{define "forgot_password_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Reset your password</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">We received a request to reset your {{index . "app_name"}} password. Click the button below to choose a new one.</p>
  <div style="background:#FFF5D6;border-radius:8px;padding:16px 20px;margin:24px 0;">
    <p style="color:#12211A;font-size:15px;line-height:1.6;margin:0;"><strong>Important:</strong> A new password does not open your existing vaults. After the reset, you need your 24-word recovery key to open them. The access keys of your recipients do not change.</p>
  </div>
  <div style="margin:28px 0;">
    <a href="{{index . "reset_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Reset Password</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email.</p>
{{template "bottom"}}
{{end}}

{{define "recover_account_subject"}}Recover your account — {{index . "app_name"}}{{end}}
{{define "recover_account_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Recover your account</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">We received a request to recover your {{index . "app_name"}} account. Have your 24-word recovery key ready, then click the button below to choose a new password.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "recover_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Recover My Account</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link expires in 24 hours. We never ask for your recovery key by email. If you did not request this, you can safely ignore this email.</p>
{{template "bottom"}}
{{end}}

{{define "beneficiary_added_subject"}}You've been added as a beneficiary{{end}}
{{define "beneficiary_added_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">You've been named as a beneficiary</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "beneficiary_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;"><strong>{{index . "owner_name"}}</strong> has named you as a beneficiary in their {{index . "app_name"}} vault. This means they've chosen to share certain important information with you if they are ever unable to do so themselves.</p>
  {{if index . "confirm_url"}}<p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Please confirm that this is your email address, so {{index . "owner_name"}} knows that these emails reach you.</p>
  <p style="margin:28px 0;"><a href="{{index . "confirm_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Confirm my email</a></p>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link can only be used once and expires on {{index . "expires_at"}}. If you don't know {{index . "owner_name"}}, you can ignore this email.</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">You don't need to do anything else right now.{{else}}<p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">No action is needed from you right now.{{end}} If the time ever comes, you'll receive an email with a secure link to access the information they've prepared for you.</p>
  <div style="background:#E8EFE6;border-radius:8px;padding:16px 20px;margin:24px 0;">
    <p style="color:#12211A;font-size:16px;font-weight:700;margin:0 0 4px;">One important thing to know</p>
    <p style="color:#12211A;font-size:15px;line-height:1.6;margin:0;">{{index . "owner_name"}} will be giving you a personal <strong>access key</strong> — a few words that unlock their vault. Keep it somewhere safe, like a sealed envelope or a secure note. <strong>Without it, the vault cannot be opened.</strong> If you haven't received it yet, ask them for it directly.</p>
  </div>
{{template "bottom"}}
{{end}}

{{define "beneficiary_delivery_subject"}}{{index . "owner_name"}} has left something for you{{end}}
{{define "beneficiary_delivery_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">{{index . "owner_name"}} left something for you</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "beneficiary_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">{{index . "owner_name"}} wanted you to have access to their secure vault. Click the button below to open it.</p>
  <div style="background:#FFF5D6;border-radius:8px;padding:16px 20px;margin:24px 0;">
    <p style="color:#12211A;font-size:16px;font-weight:700;margin:0 0 4px;">You'll need your access key</p>
    <p style="color:#12211A;font-size:15px;line-height:1.6;margin:0;">To unlock the vault you'll be asked for the personal access key {{index . "owner_name"}} shared with you. Locate it before clicking through — it's the words they gave you privately. Without it, the vault cannot be opened.</p>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link is personal to you and will expire on {{index . "expires_at"}}.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "portal_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Access Vault</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">{{index . "app_name"}} is a personal tool for sharing information with loved ones.<br>It is not a substitute for a legal will or estate plan.</p>
{{template "bottom"}}
{{end}}

{{define "beneficiary_locked_tier_subject"}}You have vault access waiting — it isn't available yet{{end}}
{{define "beneficiary_locked_tier_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">You're in the queue</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "beneficiary_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">{{index . "owner_name"}} left you access to their vault, but set it up so that access is granted in stages. Someone else receives access first — if they don't use it within {{index . "window_days"}} days, your access will become available next.</p>
  <div style="background:#E8EFE6;border-radius:8px;padding:16px 20px;margin:24px 0;">
    <p style="color:#12211A;font-size:16px;font-weight:700;margin:0 0 4px;">No action needed right now</p>
    <p style="color:#12211A;font-size:15px;line-height:1.6;margin:0;">You'll receive a separate email with your personal access link when your turn arrives. Keep the access key {{index . "owner_name"}} shared with you somewhere safe.</p>
  </div>
{{template "bottom"}}
{{end}}

{{define "trusted_contact_triggered_subject"}}A message about {{index . "owner_name"}}{{end}}
{{define "trusted_contact_triggered_body"}}
{{template "top_alarm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">A note about {{index . "owner_name"}}</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "contact_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">{{index . "owner_name"}} set you as a trusted contact in {{index . "app_name"}}. Their check-in deadline has passed and their vaults are queued for delivery. You may want to reach out to them.</p>
  {{if index . "abort_url"}}<p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">If you know {{index . "owner_name"}} is safe and this was a false alarm, you can abort the delivery on their behalf:</p>
  <p style="margin:28px 0;"><a href="{{index . "abort_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Abort Delivery</a></p>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link can only be used once and expires when the abort window closes.</p>{{end}}
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This is an automated notification. You have not been given access to any vault contents.</p>
{{template "bottom"}}
{{end}}

{{define "trusted_contact_final_warning_subject"}}You may want to check on {{index . "owner_name"}}{{end}}
{{define "trusted_contact_final_warning_body"}}
{{template "top_soon" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">You may want to reach out to {{index . "owner_name"}}</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "contact_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">{{index . "owner_name"}} has set you as a trusted contact and asked that you be notified when their check-in deadline is approaching. Their deadline is coming up soon — you may want to reach out.</p>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This is an automated notification. You have not been given access to any vault contents.</p>
{{template "bottom"}}
{{end}}

{{define "beneficiary_access_link_subject"}}Your access link — check your beneficiary status{{end}}
{{define "beneficiary_access_link_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Check your beneficiary status</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">You requested a link to view your beneficiary status in {{index . "app_name"}}. Click the button below to see which vaults you have been assigned to.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "link"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">View My Status</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link expires in 30 minutes and can only be used once. If you did not request this, you can safely ignore this email.</p>
{{template "bottom"}}
{{end}}

{{define "email_change_verify_subject"}}Confirm your new email address — {{index . "app_name"}}{{end}}
{{define "email_change_verify_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Confirm your new email</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">You requested to change your {{index . "app_name"}} account email to <strong>{{index . "new_email"}}</strong>. Click the button below to confirm this change.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "confirm_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Confirm New Email</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This link expires in 24 hours. If you didn't request this change, you can safely ignore this email — your current email will remain active.</p>
{{template "bottom"}}
{{end}}

{{define "email_change_notice_subject"}}Your {{index . "app_name"}} email address is being changed{{end}}
{{define "email_change_notice_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Email change requested</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">A request was made to change the email address on your {{index . "app_name"}} account to <strong>{{index . "new_email"}}</strong>.</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">If you made this request, no action is needed here. If you did not make this request, please sign in immediately and change your password.</p>
{{template "bottom"}}
{{end}}

{{define "invite_code_subject"}}You've been invited to {{index . "app_name"}}{{end}}
{{define "invite_code_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">You're invited to {{index . "app_name"}}</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">An admin has invited you to create an account. Use the code below or click the button to get started.</p>
  <div style="background:#E8EFE6;border-radius:8px;padding:16px 20px;margin:24px 0;">
    <p style="color:#586960;font-size:14px;margin:0 0 4px;">Your invite code</p>
    <code style="color:#0F6B43;font-size:22px;font-weight:700;letter-spacing:0.05em;">{{index . "invite_code"}}</code>
  </div>
  <div style="margin:28px 0;">
    <a href="{{index . "register_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Create Account</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">This invite expires on {{index . "expires_at"}}. If you weren't expecting this, you can safely ignore it.</p>
{{template "bottom"}}
{{end}}

{{define "checkin_grace_subject"}}Your check-in timer has been reset — {{index . "app_name"}}{{end}}
{{define "checkin_grace_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Your timer has been reset</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">{{index . "app_name"}} was briefly offline and your check-in deadline passed during that time. Your timer has been reset automatically — no action is needed on your part.</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your next check-in is now due in <strong>{{index . "interval"}}</strong>.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "dashboard_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Go to Dashboard</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">If you believe this was sent in error or have concerns about your account, please log in and review your switch settings.</p>
{{template "bottom"}}
{{end}}

{{define "access_request_subject"}}New access request — {{index . "app_name"}}{{end}}
{{define "access_request_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">New access request</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Someone has requested access to <strong>{{index . "app_name"}}</strong>.</p>
  <table style="width:100%;margin:24px 0;border-collapse:collapse;">
    <tr><td style="padding:8px 12px 8px 0;color:#586960;font-size:14px;vertical-align:top;width:80px;">Name</td><td style="padding:8px 0;color:#12211A;font-size:16px;">{{index . "name"}}</td></tr>
    <tr><td style="padding:8px 12px 8px 0;color:#586960;font-size:14px;vertical-align:top;">Email</td><td style="padding:8px 0;color:#12211A;font-size:16px;">{{index . "email"}}</td></tr>
    <tr><td style="padding:8px 12px 8px 0;color:#586960;font-size:14px;vertical-align:top;">Message</td><td style="padding:8px 0;color:#12211A;font-size:16px;">{{index . "message"}}</td></tr>
  </table>
{{template "bottom"}}
{{end}}

{{define "plan_request_subject"}}New upgrade request — {{index . "app_name"}}{{end}}
{{define "plan_request_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">New upgrade request</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">A user asks for the Plus plan. You can approve or decline the request in the admin panel.</p>
  <table style="width:100%;margin:24px 0;border-collapse:collapse;">
    <tr><td style="padding:8px 12px 8px 0;color:#586960;font-size:14px;vertical-align:top;width:80px;">Name</td><td style="padding:8px 0;color:#12211A;font-size:16px;">{{index . "name"}}</td></tr>
    <tr><td style="padding:8px 12px 8px 0;color:#586960;font-size:14px;vertical-align:top;">Email</td><td style="padding:8px 0;color:#12211A;font-size:16px;">{{index . "email"}}</td></tr>
    <tr><td style="padding:8px 12px 8px 0;color:#586960;font-size:14px;vertical-align:top;">Note</td><td style="padding:8px 0;color:#12211A;font-size:16px;">{{index . "message"}}</td></tr>
  </table>
  <div style="margin:28px 0;">
    <a href="{{index . "admin_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Open the admin panel</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "plan_approved_subject"}}You now have the Plus plan — {{index . "app_name"}}{{end}}
{{define "plan_approved_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">You now have the Plus plan</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">An admin approved your request. Settings shows what your new plan includes.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "settings_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Open my settings</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "plan_declined_subject"}}Your upgrade request — {{index . "app_name"}}{{end}}
{{define "plan_declined_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Your plan stays the same</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">An admin did not approve your request for the Plus plan. Your vaults stay as they are, and their delivery still works.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "vaults_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Open my vaults</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "test_email_subject"}}Test email — {{index . "app_name"}}{{end}}
{{define "test_email_body"}}
{{template "top_calm" .}}
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">SMTP Test — {{index . "app_name"}}</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your email configuration is working correctly. This is a test message sent from the admin panel.</p>
{{template "bottom"}}
{{end}}

{{define "test_checkin_reminder1_subject"}}[TEST] Time for your check-in — {{index . "app_name"}}{{end}}
{{define "test_checkin_reminder1_body"}}
{{template "top_calm" .}}
  <div style="background:#FFF5D6;border-radius:8px;padding:12px 16px;margin:0 0 24px;">
    <p style="color:#734B00;font-size:14px;font-weight:600;margin:0;">TEST — This is a simulated email. No action was taken and no beneficiaries were notified.</p>
  </div>
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Time for your check-in</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your next check-in is due in <strong>{{index . "time_left"}}</strong>. Take a moment to let your vault know you're okay.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Check In Now</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "test_checkin_reminder2_subject"}}[TEST] Check-in due soon — {{index . "app_name"}}{{end}}
{{define "test_checkin_reminder2_body"}}
{{template "top_soon" .}}
  <div style="background:#FFF5D6;border-radius:8px;padding:12px 16px;margin:0 0 24px;">
    <p style="color:#734B00;font-size:14px;font-weight:600;margin:0;">TEST — This is a simulated email. No action was taken and no beneficiaries were notified.</p>
  </div>
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Your check-in is due soon</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">You have <strong>{{index . "hours_left"}} hours</strong> left to check in before your vaults are queued for delivery.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">Check In Now</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "test_checkin_final_warning_subject"}}[TEST] Final reminder — check in now{{end}}
{{define "test_checkin_final_warning_body"}}
{{template "top_soon" .}}
  <div style="background:#FFF5D6;border-radius:8px;padding:12px 16px;margin:0 0 24px;">
    <p style="color:#734B00;font-size:14px;font-weight:600;margin:0;">TEST — This is a simulated email. No action was taken and no beneficiaries were notified.</p>
  </div>
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Last chance to check in</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your check-in deadline is almost here. If you don't check in soon, your vaults will be queued for delivery to your beneficiaries.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "checkin_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">I'm Okay — Check In Now</a>
  </div>
{{template "bottom"}}
{{end}}

{{define "test_switch_triggered_subject"}}[TEST] Your vaults are queued for delivery — {{index . "app_name"}}{{end}}
{{define "test_switch_triggered_body"}}
{{template "top_alarm" .}}
  <div style="background:#FFF5D6;border-radius:8px;padding:12px 16px;margin:0 0 24px;">
    <p style="color:#734B00;font-size:14px;font-weight:600;margin:0;">TEST — This is a simulated email. No action was taken and no beneficiaries were notified.</p>
  </div>
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">If you're reading this, please let us know you're okay.</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Your check-in deadline passed and your vaults have been queued for delivery to your beneficiaries. Delivery will begin on <strong>{{index . "abort_deadline"}}</strong> unless you cancel it now.</p>
  <div style="margin:28px 0;">
    <a href="{{index . "abort_url"}}" style="background:#0F6B43;color:#ffffff;text-decoration:none;padding:14px 28px;border-radius:8px;font-size:16px;font-weight:600;display:inline-block;">I'm Okay — Cancel Delivery</a>
  </div>
  <p style="color:#586960;font-size:14px;line-height:1.5;margin:0 0 16px;">If you do not cancel, your beneficiaries will receive access to your vaults as you configured.</p>
{{template "bottom"}}
{{end}}

{{define "test_trigger_aborted_subject"}}[TEST] Delivery cancelled — you're all set{{end}}
{{define "test_trigger_aborted_body"}}
{{template "top_calm" .}}
  <div style="background:#FFF5D6;border-radius:8px;padding:12px 16px;margin:0 0 24px;">
    <p style="color:#734B00;font-size:14px;font-weight:600;margin:0;">TEST — This is a simulated email. No action was taken and no beneficiaries were notified.</p>
  </div>
  <h1 style="color:#12211A;font-size:24px;font-weight:700;line-height:1.3;margin:0 0 16px;">Delivery cancelled — you're all set</h1>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">Hi {{index . "display_name"}},</p>
  <p style="color:#42534A;font-size:16px;line-height:1.6;margin:0 0 16px;">You've successfully cancelled the vault delivery. Your check-in timer has been reset. Remember to check in regularly so this doesn't happen again.</p>
{{template "bottom"}}
{{end}}
`
