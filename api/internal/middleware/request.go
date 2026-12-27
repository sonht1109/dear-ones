package middleware

import (
	"log"
	"net/http"
	"net/netip"
	"strings"
	"time"

	chimiddleware "github.com/go-chi/chi/v5/middleware"
)

// ClientIP sets RemoteAddr to the address of the client, without the port.
// Each proxy adds the address that it sees to the end of X-Forwarded-For. A client can write
// false addresses only at the start, so the last address that is not a trusted proxy is correct.
func ClientIP(trusted []netip.Prefix) func(http.Handler) http.Handler {
	isTrusted := func(ip netip.Addr) bool {
		for _, prefix := range trusted {
			if prefix.Contains(ip) {
				return true
			}
		}
		return false
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if peer, err := netip.ParseAddrPort(r.RemoteAddr); err == nil {
				ip := peer.Addr().Unmap()
				hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
				for i := len(hops) - 1; i >= 0 && isTrusted(ip); i-- {
					hop, err := netip.ParseAddr(strings.TrimSpace(hops[i]))
					if err != nil {
						break
					}
					ip = hop.Unmap()
				}
				r.RemoteAddr = ip.WithZone("").String()
			}
			next.ServeHTTP(w, r)
		})
	}
}

// Logger does not write the query, because it can contain access tokens.
func Logger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ww := chimiddleware.NewWrapResponseWriter(w, r.ProtoMajor)
		start := time.Now()
		defer func() {
			log.Printf("%s %q from %s - %d %dB in %s", r.Method, r.URL.Path, r.RemoteAddr,
				ww.Status(), ww.BytesWritten(), time.Since(start).Round(time.Microsecond))
		}()
		next.ServeHTTP(ww, r)
	})
}

// LimitBody stops very large requests before they fill the memory.
func LimitBody(bytes int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			r.Body = http.MaxBytesReader(w, r.Body, bytes)
			next.ServeHTTP(w, r)
		})
	}
}
