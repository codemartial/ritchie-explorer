// This file serves the page, which each request derives from the current source of the
// program.
package main

import (
	"cmp"
	"fmt"
	"net"
	"net/http"
	"os/exec"
	"runtime"
	"time"

	"ritchie.dev/internal/driver"
)

const (
	defaultHost    = "127.0.0.1"
	defaultAddress = defaultHost + ":7826"

	headerTimeout = 5 * time.Second

	contentPolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
)

// site serves the page of one program.
type site struct {
	inputs   []string
	host     driver.Host
	loopback bool
}

// serve listens on the address of a command line and serves the page until the process ends.
func serve(r request, h driver.Host) error {
	l, err := net.Listen("tcp", cmp.Or(r.listen, defaultAddress))
	if err != nil && r.listen == "" {
		l, err = net.Listen("tcp", net.JoinHostPort(defaultHost, "0"))
	}
	if err != nil {
		return err
	}
	at := l.Addr().(*net.TCPAddr)
	host := at.IP.String()
	if at.IP.IsUnspecified() {
		host = defaultHost
	}
	url := fmt.Sprintf("http://%s/", net.JoinHostPort(host, fmt.Sprint(at.Port)))
	fmt.Fprintln(h.Stdout, url)
	if r.open {
		if err := browse(url); err != nil {
			fmt.Fprintf(h.Stderr, "%s: the browser did not open: %v\n", h.Name, err)
		}
	}
	server := &http.Server{Handler: site{inputs: r.inputs, host: h, loopback: at.IP.IsLoopback()}, ReadHeaderTimeout: headerTimeout}
	return server.Serve(l)
}

// browse opens an address in the browser of the operating system.
func browse(url string) error {
	open := []string{"xdg-open"}
	switch runtime.GOOS {
	case "darwin":
		open = []string{"open"}
	case "windows":
		open = []string{"rundll32", "url.dll,FileProtocolHandler"}
	}
	c := exec.Command(open[0], append(open[1:], url)...)
	if err := c.Start(); err != nil {
		return err
	}
	go c.Wait()
	return nil
}

// local reports whether the host of a request is a loopback address or localhost.
func local(host string) bool {
	if name, _, err := net.SplitHostPort(host); err == nil {
		host = name
	}
	if host == "localhost" {
		return true
	}
	if len(host) > 1 && host[0] == '[' && host[len(host)-1] == ']' {
		host = host[1 : len(host)-1]
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func (s site) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	switch {
	case s.loopback && !local(req.Host):
		http.Error(w, "the host of the request is not a loopback address", http.StatusForbidden)
		return
	case req.URL.Path != "/":
		http.NotFound(w, req)
		return
	case req.Method != http.MethodGet && req.Method != http.MethodHead:
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "the page is read-only", http.StatusMethodNotAllowed)
		return
	}
	var content any
	m, diags, err := inspect(s.inputs, s.host)
	content = m
	if len(diags) > 0 {
		content = rejected(diags)
	}
	var page []byte
	if err == nil {
		page, err = assemble(web, content)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	header := w.Header()
	header.Set("Content-Type", "text/html; charset=utf-8")
	header.Set("Content-Security-Policy", contentPolicy)
	header.Set("Cache-Control", "no-store")
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Referrer-Policy", "no-referrer")
	w.Write(page)
}
