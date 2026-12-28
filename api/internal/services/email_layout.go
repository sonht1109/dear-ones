package services

// emailLayout is the page around each email in all languages. The colors are from DESIGN.md.
// The band shows the state: green is calm, yellow is soon, red is an alarm.
// An email starts with one of the "top_" templates and ends with "bottom".
const emailLayout = `
{{define "open"}}<!DOCTYPE html>
<html lang="{{template "lang"}}"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
</head>
<body style="margin:0;padding:0;background:#F1F5F0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F0;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;text-align:left;font-family:'Be Vietnam Pro',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"><tr>
{{end}}

{{define "top_calm"}}{{template "open"}}<td style="background:#0F6B43;color:#ffffff;border-bottom:4px dotted #ffffff;border-radius:10px 10px 0 0;padding:14px 32px 12px;font-size:16px;font-weight:700;">{{index . "app_name"}}</td>{{template "card"}}{{end}}
{{define "top_soon"}}{{template "open"}}<td style="background:#F5B82E;color:#2B1E00;border-bottom:4px dotted #ffffff;border-radius:10px 10px 0 0;padding:14px 32px 12px;font-size:16px;font-weight:700;">{{index . "app_name"}}</td>{{template "card"}}{{end}}
{{define "top_alarm"}}{{template "open"}}<td style="background:#BC2F28;color:#ffffff;border-bottom:4px dotted #ffffff;border-radius:10px 10px 0 0;padding:14px 32px 12px;font-size:16px;font-weight:700;">{{index . "app_name"}}</td>{{template "card"}}{{end}}

{{define "card"}}</tr><tr>
<td style="background:#ffffff;border:1px solid #CFDACC;border-top:none;border-radius:0 0 10px 10px;padding:28px 32px 16px;">
{{end}}

{{define "bottom"}}</td></tr></table>
</td></tr></table>
</body></html>{{end}}
`
