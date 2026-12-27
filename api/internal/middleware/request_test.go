package middleware

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestClientIP(t *testing.T) {
	trusted := []netip.Prefix{netip.MustParsePrefix("127.0.0.0/8"), netip.MustParsePrefix("172.16.0.0/12")}
	tests := []struct {
		name, remote string
		forwarded    []string
		want         string
	}{
		{"no proxy", "203.0.113.5:1234", nil, "203.0.113.5"},
		{"no proxy, false header", "203.0.113.5:1234", []string{"1.1.1.1"}, "203.0.113.5"},
		{"proxies", "172.18.0.3:1234", []string{"203.0.113.5, 172.18.0.1"}, "203.0.113.5"},
		{"proxies, false address first", "172.18.0.3:1234", []string{"1.1.1.1", "203.0.113.5, ::ffff:172.18.0.1"}, "203.0.113.5"},
		{"false text", "172.18.0.3:1234", []string{"203.0.113.5, x"}, "172.18.0.3"},
		{"only proxies", "172.18.0.3:1234", []string{"172.18.0.1"}, "172.18.0.1"},
		{"IPv6", "172.18.0.3:1234", []string{"2001:db8::1"}, "2001:db8::1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest("GET", "/", nil)
			r.RemoteAddr = tt.remote
			r.Header["X-Forwarded-For"] = tt.forwarded
			var got string
			ClientIP(trusted)(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { got = r.RemoteAddr })).
				ServeHTTP(httptest.NewRecorder(), r)
			if got != tt.want {
				t.Fatalf("got %q, want %q", got, tt.want)
			}
		})
	}
}
