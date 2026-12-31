package services

import (
	"fmt"
	"math"
	"net/url"
	"slices"
	"time"
)

const defaultLanguage = "en"

// The web app has the same list in web/src/i18n/config.ts.
var languages = []string{"en", "vi"}

// languageOr returns the first supported language, or English.
func languageOr(candidates ...string) string {
	for _, lang := range candidates {
		if slices.Contains(languages, lang) {
			return lang
		}
	}
	return defaultLanguage
}

func formatDate(lang string, t time.Time) string {
	if lang == "vi" {
		return fmt.Sprintf("%d tháng %d, %d", t.Day(), t.Month(), t.Year())
	}
	return t.Format("January 2, 2006")
}

var weekdaysVI = [...]string{"Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"}

func formatDeadline(lang string, t time.Time) string {
	if lang == "vi" {
		return fmt.Sprintf("%s %s, %d tháng %d", t.Format("15:04 (MST)"), weekdaysVI[t.Weekday()], t.Day(), t.Month())
	}
	return t.Format("Monday, January 2 at 3:04 PM MST")
}

func formatDays(lang string, days int) string {
	switch {
	case lang == "vi":
		return fmt.Sprintf("%d ngày", days)
	case days == 1:
		return "1 day"
	default:
		return fmt.Sprintf("%d days", days)
	}
}

// formatHoursLeft rounds to full hours, because the checker sends an email a short time after it is due.
func formatHoursLeft(lang string, d time.Duration) string {
	hours := int(math.Round(d.Hours()))
	switch {
	case hours < 1 && lang == "vi":
		return "chưa đến 1 giờ"
	case hours < 1:
		return "less than 1 hour"
	case hours >= 48 && hours%24 == 0:
		return formatDays(lang, hours/24)
	case lang == "vi":
		return fmt.Sprintf("%d giờ", hours)
	case hours == 1:
		return "1 hour"
	default:
		return fmt.Sprintf("%d hours", hours)
	}
}

// linkWithLanguage makes the page of an email link open in the language of the email.
func linkWithLanguage(link, lang string) string {
	u, err := url.Parse(link)
	if link == "" || err != nil {
		return link
	}
	q := u.Query()
	q.Set("lang", lang)
	u.RawQuery = q.Encode()
	return u.String()
}
