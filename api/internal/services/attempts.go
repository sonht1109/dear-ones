package services

import (
	"net/http"
	"net/netip"
	"sync"
	"time"

	"github.com/sonht1109/dear-ones/api/internal/apierr"
)

const (
	maxAttempts   = 10
	attemptWindow = 15 * time.Minute
	// A code stays valid for one period before and after its own period.
	totpCodeLife = 90 * time.Second
)

// attemptLimiter counts wrong passwords and codes. The counts are in memory, so a restart clears them.
type attemptLimiter struct {
	mu        sync.Mutex
	entries   map[string]attempts
	usedCodes map[string]time.Time
}

type attempts struct {
	count int
	until time.Time
}

func (l *attemptLimiter) check(key string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if a := l.entries[key]; a.count >= maxAttempts && time.Now().Before(a.until) {
		return apierr.New(http.StatusTooManyRequests, "account_locked",
			"Too many wrong attempts. Try again in 15 minutes.")
	}
	return nil
}

func (l *attemptLimiter) fail(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if l.entries == nil {
		l.entries = make(map[string]attempts)
	}
	for k, a := range l.entries {
		if now.After(a.until) {
			delete(l.entries, k)
		}
	}
	l.entries[key] = attempts{count: l.entries[key].count + 1, until: now.Add(attemptWindow)}
}

func (l *attemptLimiter) reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.entries, key)
}

// useCode returns false if the user already used this code.
func (l *attemptLimiter) useCode(userID, code string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if l.usedCodes == nil {
		l.usedCodes = make(map[string]time.Time)
	}
	for k, until := range l.usedCodes {
		if now.After(until) {
			delete(l.usedCodes, k)
		}
	}
	key := userID + ":" + code
	if _, used := l.usedCodes[key]; used {
		return false
	}
	l.usedCodes[key] = now.Add(totpCodeLife)
	return true
}

// loginKey includes the address. If not, a stranger could lock the owner out
// with wrong passwords, and the owner could not stop the delivery.
func loginKey(email, ip string) string {
	if addr, err := netip.ParseAddr(ip); err == nil && addr.Is6() {
		if prefix, err := addr.Prefix(64); err == nil {
			ip = prefix.String()
		}
	}
	return "login:" + email + ":" + ip
}

func confirmKey(userID string) string { return "confirm:" + userID }
func mfaKey(userID string) string     { return "mfa:" + userID }
