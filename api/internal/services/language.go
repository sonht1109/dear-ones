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

// formatTimeLeft returns a human-readable time-remaining string, mirroring the frontend
// formatDeadlineCountdown: hours+minutes when < 24 h, days otherwise.
func formatTimeLeft(lang string, d time.Duration) string {
	overdue, hourUnit, minuteUnit := "overdue", "h", "m"
	if lang == "vi" {
		overdue, hourUnit, minuteUnit = "quá hạn", " giờ", " phút"
	}
	if d <= 0 {
		return overdue
	}
	if d < 24*time.Hour {
		h := int(d.Hours())
		m := int(d.Minutes()) % 60
		if h == 0 {
			return fmt.Sprintf("%d%s", m, minuteUnit)
		}
		if m == 0 {
			return fmt.Sprintf("%d%s", h, hourUnit)
		}
		return fmt.Sprintf("%d%s %d%s", h, hourUnit, m, minuteUnit)
	}
	return formatDays(lang, int(math.Round(d.Hours()/24)))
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
