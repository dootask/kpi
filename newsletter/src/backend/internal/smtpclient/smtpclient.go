package smtpclient

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"mime"
	"net"
	"net/smtp"
	"strings"
	"sync"
	"time"
)

type Message struct {
	From               string
	FromName           string
	ReplyTo            string
	To                 string
	Subject            string
	TextBody           string
	HTMLBody           string
	MessageID          string
	ListUnsubscribeURL string
	ExtraHeaders       map[string]string
}

type RelayConfig struct {
	Mode     string // local_mock | smtp
	Host     string
	Port     int
	TLSMode  string // starttls | implicit_tls | none
	Username string
	Password string
	Timeout  time.Duration
}

type SendResult struct {
	Phase       string // connect | rcpt | data | post_data
	SMTPCode    int
	Outcome     string // submitted_to_relay | soft_fail | hard_fail | uncertain
	Detail      string
	RawEML      string
}

// Transport abstracts real SMTP and local mock relay for deterministic testing.
type Transport interface {
	Send(ctx context.Context, cfg RelayConfig, msg Message) SendResult
	TestConnection(ctx context.Context, cfg RelayConfig) (int, string, error)
}

// BuildEML generates a standards-compliant RFC 5322 multipart/alternative EML
// with List-Unsubscribe and RFC 8058 List-Unsubscribe-Post headers.
func BuildEML(msg Message) string {
	var b bytes.Buffer
	fromHeader := msg.From
	if strings.TrimSpace(msg.FromName) != "" {
		fromHeader = fmt.Sprintf("%s <%s>", mime.BEncoding.Encode("utf-8", msg.FromName), msg.From)
	}
	boundary := "nl-alt-boundary-01928374"

	b.WriteString("From: " + fromHeader + "\r\n")
	b.WriteString("To: <" + msg.To + ">\r\n")
	if strings.TrimSpace(msg.ReplyTo) != "" {
		b.WriteString("Reply-To: <" + strings.TrimSpace(msg.ReplyTo) + ">\r\n")
	}
	b.WriteString("Subject: " + mime.BEncoding.Encode("utf-8", msg.Subject) + "\r\n")
	b.WriteString("Date: " + time.Now().UTC().Format(time.RFC1123Z) + "\r\n")
	if strings.TrimSpace(msg.MessageID) != "" {
		b.WriteString("Message-ID: " + msg.MessageID + "\r\n")
	}
	b.WriteString("MIME-Version: 1.0\r\n")
	if strings.TrimSpace(msg.ListUnsubscribeURL) != "" {
		b.WriteString("List-Unsubscribe: <" + msg.ListUnsubscribeURL + ">\r\n")
		b.WriteString("List-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n")
	}
	b.WriteString("Auto-Submitted: auto-generated\r\n")
	b.WriteString("Precedence: bulk\r\n")
	for k, v := range msg.ExtraHeaders {
		if k != "" && v != "" && !strings.ContainsAny(k+v, "\r\n") {
			b.WriteString(k + ": " + v + "\r\n")
		}
	}
	b.WriteString("Content-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n\r\n")

	// Plain text part
	b.WriteString("--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/plain; charset=utf-8\r\n")
	b.WriteString("Content-Transfer-Encoding: base64\r\n\r\n")
	b.WriteString(wrapBase64(msg.TextBody))
	b.WriteString("\r\n")

	// HTML part
	b.WriteString("--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/html; charset=utf-8\r\n")
	b.WriteString("Content-Transfer-Encoding: base64\r\n\r\n")
	b.WriteString(wrapBase64(msg.HTMLBody))
	b.WriteString("\r\n--" + boundary + "--\r\n")

	return b.String()
}

func wrapBase64(s string) string {
	enc := base64.StdEncoding.EncodeToString([]byte(s))
	var out strings.Builder
	for i := 0; i < len(enc); i += 76 {
		end := i + 76
		if end > len(enc) {
			end = len(enc)
		}
		out.WriteString(enc[i:end])
		out.WriteString("\r\n")
	}
	return out.String()
}

// DefaultTransport implements both standard SMTP (TLS/STARTTLS) and local mock relay.
type DefaultTransport struct {
	mu           sync.RWMutex
	mockRules    map[string]string // recipient email_key -> "ok" | "timeout_after_data" | "hard_550" | "soft_451"
	mockCaptured []Message
}

func NewDefaultTransport() *DefaultTransport {
	return &DefaultTransport{
		mockRules: make(map[string]string),
	}
}

func (t *DefaultTransport) SetMockRule(emailKey string, behavior string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if behavior == "" {
		delete(t.mockRules, emailKey)
	} else {
		t.mockRules[emailKey] = behavior
	}
}

func (t *DefaultTransport) ClearMockRules() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.mockRules = make(map[string]string)
}

func (t *DefaultTransport) Send(ctx context.Context, cfg RelayConfig, msg Message) SendResult {
	eml := BuildEML(msg)
	if cfg.Mode != "smtp" || strings.TrimSpace(cfg.Host) == "" {
		return t.sendLocalMock(msg, eml)
	}
	return t.sendSMTP(ctx, cfg, msg, eml)
}

func (t *DefaultTransport) sendLocalMock(msg Message, eml string) SendResult {
	t.mu.Lock()
	rule := t.mockRules[msg.To]
	t.mockCaptured = append(t.mockCaptured, msg)
	t.mu.Unlock()

	switch rule {
	case "timeout_after_data":
		return SendResult{
			Phase:    "post_data",
			SMTPCode: 0,
			Outcome:  "uncertain",
			Detail:   "mock relay: i/o timeout waiting for final 250 OK after DATA terminator; delivery state uncertain",
			RawEML:   eml,
		}
	case "hard_550":
		return SendResult{
			Phase:    "rcpt",
			SMTPCode: 550,
			Outcome:  "hard_fail",
			Detail:   "mock relay: 550 5.1.1 User unknown",
			RawEML:   eml,
		}
	case "soft_451":
		return SendResult{
			Phase:    "rcpt",
			SMTPCode: 451,
			Outcome:  "soft_fail",
			Detail:   "mock relay: 451 4.3.0 Temporary local problem, please try later",
			RawEML:   eml,
		}
	default:
		return SendResult{
			Phase:    "post_data",
			SMTPCode: 250,
			Outcome:  "submitted_to_relay",
			Detail:   "250 2.0.0 OK accepted by local simulated relay (queued for local inspection)",
			RawEML:   eml,
		}
	}
}

func (t *DefaultTransport) sendSMTP(ctx context.Context, cfg RelayConfig, msg Message, eml string) SendResult {
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	addr := fmt.Sprintf("%s:%d", cfg.Host, cfg.Port)
	dialer := &net.Dialer{Timeout: timeout}

	var conn net.Conn
	var err error
	if cfg.TLSMode == "implicit_tls" {
		tlsDialer := &tls.Dialer{
			NetDialer: dialer,
			Config:    &tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12},
		}
		conn, err = tlsDialer.DialContext(ctx, "tcp", addr)
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return SendResult{Phase: "connect", SMTPCode: 0, Outcome: "soft_fail", Detail: "dial failed: " + err.Error(), RawEML: eml}
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(timeout))

	c, err := smtp.NewClient(conn, cfg.Host)
	if err != nil {
		return SendResult{Phase: "connect", SMTPCode: 0, Outcome: "soft_fail", Detail: "smtp handshake failed: " + err.Error(), RawEML: eml}
	}
	defer c.Close()

	if cfg.TLSMode == "starttls" {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(&tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12}); err != nil {
				return SendResult{Phase: "connect", SMTPCode: 0, Outcome: "soft_fail", Detail: "STARTTLS failed: " + err.Error(), RawEML: eml}
			}
		}
	}

	if strings.TrimSpace(cfg.Username) != "" {
		auth := smtp.PlainAuth("", cfg.Username, cfg.Password, cfg.Host)
		if err := c.Auth(auth); err != nil {
			return SendResult{Phase: "connect", SMTPCode: 535, Outcome: "hard_fail", Detail: "SMTP auth failed: " + err.Error(), RawEML: eml}
		}
	}

	if err := c.Mail(msg.From); err != nil {
		return classifySMTPErr("rcpt", err, eml)
	}
	if err := c.Rcpt(msg.To); err != nil {
		return classifySMTPErr("rcpt", err, eml)
	}

	wc, err := c.Data()
	if err != nil {
		return classifySMTPErr("data", err, eml)
	}
	if _, err := wc.Write([]byte(eml)); err != nil {
		_ = wc.Close()
		if isTimeoutErr(err) {
			return SendResult{Phase: "post_data", SMTPCode: 0, Outcome: "uncertain", Detail: "timeout during DATA write: " + err.Error(), RawEML: eml}
		}
		return classifySMTPErr("data", err, eml)
	}
	if err := wc.Close(); err != nil {
		// Timeout or dropped connection after DATA terminator leaves delivery state UNCERTAIN!
		if isTimeoutErr(err) || strings.Contains(strings.ToLower(err.Error()), "eof") || strings.Contains(strings.ToLower(err.Error()), "reset") {
			return SendResult{Phase: "post_data", SMTPCode: 0, Outcome: "uncertain", Detail: "post-DATA response lost/timeout: " + err.Error(), RawEML: eml}
		}
		return classifySMTPErr("post_data", err, eml)
	}

	_ = c.Quit()
	return SendResult{
		Phase:    "post_data",
		SMTPCode: 250,
		Outcome:  "submitted_to_relay",
		Detail:   "250 OK accepted by SMTP relay",
		RawEML:   eml,
	}
}

func (t *DefaultTransport) TestConnection(ctx context.Context, cfg RelayConfig) (int, string, error) {
	if cfg.Mode != "smtp" || strings.TrimSpace(cfg.Host) == "" {
		return 250, "Local simulated relay active (no external SMTP configured)", nil
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	addr := fmt.Sprintf("%s:%d", cfg.Host, cfg.Port)
	dialer := &net.Dialer{Timeout: timeout}
	var conn net.Conn
	var err error
	if cfg.TLSMode == "implicit_tls" {
		tlsDialer := &tls.Dialer{
			NetDialer: dialer,
			Config:    &tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12},
		}
		conn, err = tlsDialer.DialContext(ctx, "tcp", addr)
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return 0, "", err
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(timeout))
	c, err := smtp.NewClient(conn, cfg.Host)
	if err != nil {
		return 0, "", err
	}
	defer c.Close()
	if cfg.TLSMode == "starttls" {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(&tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12}); err != nil {
				return 0, "", err
			}
		}
	}
	if strings.TrimSpace(cfg.Username) != "" {
		auth := smtp.PlainAuth("", cfg.Username, cfg.Password, cfg.Host)
		if err := c.Auth(auth); err != nil {
			return 535, "", err
		}
	}
	_ = c.Quit()
	return 250, "SMTP relay handshake and authentication succeeded", nil
}

func isTimeoutErr(err error) bool {
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		return true
	}
	return errors.Is(err, context.DeadlineExceeded)
}

func classifySMTPErr(phase string, err error, eml string) SendResult {
	msg := err.Error()
	code := 0
	if len(msg) >= 3 && msg[0] >= '4' && msg[0] <= '5' {
		fmt.Sscanf(msg[:3], "%d", &code)
	}
	if code >= 500 && code < 600 {
		return SendResult{Phase: phase, SMTPCode: code, Outcome: "hard_fail", Detail: msg, RawEML: eml}
	}
	return SendResult{Phase: phase, SMTPCode: code, Outcome: "soft_fail", Detail: msg, RawEML: eml}
}
