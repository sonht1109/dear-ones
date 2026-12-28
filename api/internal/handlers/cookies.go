package handlers

import (
	"net/http"
	"time"

	"github.com/sonht1109/dear-ones/api/internal/config"
)

const refreshCookiePath = "/api/v1"

func setRefreshCookie(w http.ResponseWriter, cfg *config.Config, token string) {
	clearOldRefreshCookie(w)
	http.SetCookie(w, &http.Cookie{
		Name:     "refresh_token",
		Value:    token,
		Path:     refreshCookiePath,
		HttpOnly: true,
		Secure:   cfg.Env == "production",
		SameSite: http.SameSiteStrictMode,
		MaxAge:   int((7 * 24 * time.Hour).Seconds()),
	})
}

func clearRefreshCookie(w http.ResponseWriter) {
	clearOldRefreshCookie(w)
	http.SetCookie(w, &http.Cookie{Name: "refresh_token", Path: refreshCookiePath, HttpOnly: true, MaxAge: -1})
}

// Older versions used this path after a passkey login. The browser sends that cookie first, so it must go away.
func clearOldRefreshCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: "refresh_token", Path: "/api/v1/auth", HttpOnly: true, MaxAge: -1})
}
