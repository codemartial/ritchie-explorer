// This file serves the website. Each request derives its page from the current source of
// the program.
package main

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"html/template"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"ritchie.dev/internal/driver"
)

const (
	defaultAddress = "127.0.0.1:7826"

	readTimeout = 5 * time.Second
	idleTimeout = 2 * time.Minute

	contentPolicy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
)

// served holds the media type of each kind of file that the website serves.
var served = map[string]string{
	".css":   "text/css; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".woff2": "font/woff2",
}

var listing = template.Must(template.New("programs").Parse(`{{range .}}<section>
{{with .Title}}<h2>{{.}}</h2>
{{end}}<ul>
{{range .Programs}}<li><a href="{{.Href}}"><span class="title">{{.Title}}</span><span class="file">{{.File}}</span></a></li>
{{end}}</ul>
</section>
{{else}}<p class="none">The directories of this website hold no Ritchie program.</p>
{{end}}`))

// shelf is the programs of one directory.
type shelf struct {
	Title    string
	Programs []program
}

// site serves the programs of a command line.
type site struct {
	inputs   []string
	host     driver.Host
	loopback bool
	version  string
	// compiling admits one compilation at a time.
	compiling *sync.Mutex
}

// newSite returns the website of the inputs of a command line.
func newSite(inputs []string, h driver.Host, loopback bool) (*site, error) {
	if _, err := library(inputs, h.Dir); err != nil {
		return nil, err
	}
	sum := sha256.New()
	err := fs.WalkDir(web, ".", func(name string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		data, err := fs.ReadFile(web, name)
		fmt.Fprintf(sum, "%s %d\n", name, len(data))
		sum.Write(data)
		return err
	})
	if err != nil {
		return nil, err
	}
	return &site{inputs, h, loopback, fmt.Sprintf(`W/"%x"`, sum.Sum(nil)[:12]), &sync.Mutex{}}, nil
}

// serve listens on the address of a command line and serves the website until the process ends.
func serve(r request, h driver.Host) error {
	l, err := net.Listen("tcp", r.listen)
	if err != nil {
		return err
	}
	defer l.Close()
	at := l.Addr().(*net.TCPAddr)
	s, err := newSite(r.inputs, h, at.IP.IsLoopback())
	if err != nil {
		return err
	}
	urls := addresses(at)
	for _, u := range urls {
		fmt.Fprintln(h.Stdout, u)
	}
	if r.open {
		if err := browse(urls[0]); err != nil {
			fmt.Fprintf(h.Stderr, "%s: the browser did not open: %v\n", h.Name, err)
		}
	}
	server := &http.Server{Handler: s.handler(), ReadTimeout: readTimeout, IdleTimeout: idleTimeout}
	return server.Serve(l)
}

// addresses returns the URLs that reach a listener. A listener on every interface has one URL for the
// loopback address and one for each other address of version 4.
func addresses(at *net.TCPAddr) []string {
	ips := []net.IP{at.IP}
	if at.IP.IsUnspecified() {
		ips = []net.IP{net.IPv4(127, 0, 0, 1)}
		all, _ := net.InterfaceAddrs()
		for _, a := range all {
			if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && !n.IP.IsLoopback() && !n.IP.IsLinkLocalUnicast() {
				ips = append(ips, n.IP)
			}
		}
	}
	urls := make([]string, len(ips))
	for i, ip := range ips {
		urls[i] = fmt.Sprintf("http://%s/", net.JoinHostPort(ip.String(), fmt.Sprint(at.Port)))
	}
	return urls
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

// admits reports whether the website answers a request for a host. A page of another website
// can direct a domain of its own to this server, so the host is an IP address, localhost, or
// the host name of this machine. A loopback listener admits only loopback addresses.
func (s *site) admits(host string) bool {
	if name, _, err := net.SplitHostPort(host); err == nil {
		host = name
	}
	host = strings.ToLower(strings.TrimSuffix(strings.Trim(host, "[]"), "."))
	if host == "localhost" {
		return true
	}
	if ip := net.ParseIP(host); ip != nil {
		return !s.loopback || ip.IsLoopback()
	}
	own, err := os.Hostname()
	if s.loopback || err != nil || own == "" {
		return false
	}
	short, _, _ := strings.Cut(strings.ToLower(own), ".")
	return host == strings.ToLower(own) || host == short || host == short+".local"
}

// handler returns the routes of the website.
func (s *site) handler() http.Handler {
	routes := http.NewServeMux()
	routes.HandleFunc("GET /{$}", s.home)
	routes.HandleFunc("GET "+programsPath+"{slug...}", s.program)
	routes.HandleFunc("GET "+assetsPath+"{name...}", s.asset)
	return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if !s.admits(req.Host) {
			http.Error(w, "the website does not answer requests for this host", http.StatusForbidden)
			return
		}
		header := w.Header()
		header.Set("Content-Security-Policy", contentPolicy)
		header.Set("X-Content-Type-Options", "nosniff")
		header.Set("Referrer-Policy", "no-referrer")
		header.Set("Vary", "Accept-Encoding")
		if !acceptsGzip(req.Header.Values("Accept-Encoding")) {
			routes.ServeHTTP(w, req)
			return
		}
		// A range counts the bytes of the uncompressed file.
		req.Header.Del("Range")
		out := &compressed{ResponseWriter: w}
		defer out.close()
		routes.ServeHTTP(out, req)
	})
}

// acceptsGzip reports whether the values of an Accept-Encoding header admit gzip.
func acceptsGzip(values []string) bool {
	for coding := range strings.SplitSeq(strings.Join(values, ","), ",") {
		name, params, _ := strings.Cut(coding, ";")
		if !strings.EqualFold(strings.TrimSpace(name), "gzip") {
			continue
		}
		weight, found := strings.CutPrefix(strings.ReplaceAll(params, " ", ""), "q=")
		return !found || strings.Trim(weight, "0.") != ""
	}
	return false
}

// compressed is a response that sends text with gzip. Other media and errors pass unchanged.
type compressed struct {
	http.ResponseWriter
	gzip  *gzip.Writer
	begun bool
}

func (c *compressed) WriteHeader(status int) {
	header := c.Header()
	if !c.begun && status == http.StatusOK && strings.HasPrefix(header.Get("Content-Type"), "text/") {
		header.Del("Content-Length")
		header.Del("Accept-Ranges")
		header.Set("Content-Encoding", "gzip")
		c.gzip = gzip.NewWriter(c.ResponseWriter)
	}
	c.begun = true
	c.ResponseWriter.WriteHeader(status)
}

func (c *compressed) Write(data []byte) (int, error) {
	if !c.begun {
		c.WriteHeader(http.StatusOK)
	}
	if c.gzip == nil {
		return c.ResponseWriter.Write(data)
	}
	return c.gzip.Write(data)
}

// close completes the compressed text.
func (c *compressed) close() {
	if c.gzip != nil {
		c.gzip.Close()
	}
}

// home serves the list of the programs, or directs to the program when there is only one.
func (s *site) home(w http.ResponseWriter, req *http.Request) {
	programs, err := library(s.inputs, s.host.Dir)
	if err != nil {
		s.fail(w, err)
		return
	}
	if len(programs) == 1 {
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, req, programs[0].Href(), http.StatusFound)
		return
	}
	var list bytes.Buffer
	if err := listing.Execute(&list, shelves(programs)); err != nil {
		s.fail(w, err)
		return
	}
	mark, err := logo(web, "/", "Programs")
	if err != nil {
		s.fail(w, err)
		return
	}
	text, err := help()
	if err != nil {
		s.fail(w, err)
		return
	}
	style, script := linked(homeStyles, homeScripts)
	page, err := fill(web, homePage, style, mark, part{programsMarker, list.String()}, text, script)
	s.write(w, page, err)
}

// shelves returns the programs by directory. The programs without a directory come first.
func shelves(programs []program) []shelf {
	var out []shelf
	for _, p := range programs {
		i := slices.IndexFunc(out, func(s shelf) bool { return s.Title == p.group() })
		if i < 0 {
			i = len(out)
			out = append(out, shelf{Title: p.group()})
		}
		out[i].Programs = append(out[i].Programs, p)
	}
	slices.SortStableFunc(out, func(a, b shelf) int { return strings.Compare(a.Title, b.Title) })
	return out
}

// program serves the page of one program.
func (s *site) program(w http.ResponseWriter, req *http.Request) {
	programs, err := library(s.inputs, s.host.Dir)
	if err != nil {
		s.fail(w, err)
		return
	}
	slug := req.PathValue("slug")
	i := slices.IndexFunc(programs, func(p program) bool { return p.slug == slug })
	if i < 0 {
		http.NotFound(w, req)
		return
	}
	content, err := s.inspect(programs[i])
	if err != nil {
		s.fail(w, err)
		return
	}
	model, err := embedded(content)
	if err != nil {
		s.fail(w, err)
		return
	}
	target, label, home := "/", "Programs", `<a class="home" href="/">Programs</a>`
	if len(programs) == 1 {
		target, label, home = "#/context", "Whole program", ""
	}
	mark, err := logo(web, target, label)
	if err != nil {
		s.fail(w, err)
		return
	}
	text, err := help()
	if err != nil {
		s.fail(w, err)
		return
	}
	style, script := linked(styles, scripts)
	page, err := fill(web, programPage, style, mark, part{homeMarker, home}, text, model, script)
	s.write(w, page, err)
}

// inspect returns the model of a program, or its diagnostics when the compiler rejects it.
func (s *site) inspect(p program) (any, error) {
	s.compiling.Lock()
	defer s.compiling.Unlock()
	m, diags, err := inspect(p.inputs, s.host)
	if len(diags) > 0 {
		return rejected(diags), err
	}
	return m, err
}

// asset serves one style sheet, script, or font. A browser keeps it and asks whether the version is current.
func (s *site) asset(w http.ResponseWriter, req *http.Request) {
	name := req.PathValue("name")
	media := served[path.Ext(name)]
	data, err := fs.ReadFile(web, name)
	if media == "" || err != nil {
		http.NotFound(w, req)
		return
	}
	header := w.Header()
	header.Set("Content-Type", media)
	header.Set("Cache-Control", "no-cache")
	header.Set("ETag", s.version)
	http.ServeContent(w, req, name, time.Time{}, bytes.NewReader(data))
}

// write sends a page or the error that prevented it.
func (s *site) write(w http.ResponseWriter, page []byte, err error) {
	if err != nil {
		s.fail(w, err)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(page)
}

// fail reports an error on standard error. The response omits it, because it can state paths of this machine.
func (s *site) fail(w http.ResponseWriter, err error) {
	fmt.Fprintf(s.host.Stderr, "%s: %v\n", s.host.Name, err)
	http.Error(w, "the server cannot produce this page, and its standard error states the reason", http.StatusInternalServerError)
}
