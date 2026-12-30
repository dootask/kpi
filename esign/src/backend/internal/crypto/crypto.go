package crypto

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"strings"
)

func SHA256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func SHA256String(s string) string {
	return SHA256Hex([]byte(s))
}

func GenerateHighEntropyToken(byteLen int) (string, error) {
	if byteLen < 16 {
		byteLen = 32
	}
	buf := make([]byte, byteLen)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func GenerateVerifyCode() (string, error) {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	buf := make([]byte, 12)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	chars := make([]byte, 12)
	for i, b := range buf {
		chars[i] = alphabet[int(b)%len(alphabet)]
	}
	return fmt.Sprintf("ES-%s-%s-%s", string(chars[0:4]), string(chars[4:8]), string(chars[8:12])), nil
}

func GenerateOTPCode() (string, error) {
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	digits := make([]byte, 6)
	for i, b := range buf {
		digits[i] = '0' + (b % 10)
	}
	return string(digits), nil
}

func HashSecret(raw string) string {
	return SHA256String(strings.TrimSpace(raw))
}

func VerifySecretHash(raw, expectedHash string) bool {
	if expectedHash == "" {
		return false
	}
	got := HashSecret(raw)
	return subtle.ConstantTimeCompare([]byte(got), []byte(expectedHash)) == 1
}

type KeyPair struct {
	KeyID         string
	PublicKeyB64  string
	PrivateKeyB64 string
	PublicKeyPEM  string
	Fingerprint   string
}

func GenerateEd25519KeyPair() (*KeyPair, error) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, fmt.Errorf("generate ed25519 key: %w", err)
	}
	fp := SHA256Hex(pub)
	keyID := "org-ed25519-" + fp[:12]
	pemStr, err := PublicKeyToPEM(pub)
	if err != nil {
		return nil, err
	}
	return &KeyPair{
		KeyID:         keyID,
		PublicKeyB64:  base64.StdEncoding.EncodeToString(pub),
		PrivateKeyB64: base64.StdEncoding.EncodeToString(priv),
		PublicKeyPEM:  pemStr,
		Fingerprint:   fp,
	}, nil
}

func PublicKeyToPEM(pub ed25519.PublicKey) (string, error) {
	der, err := x509.MarshalPKIXPublicKey(pub)
	if err != nil {
		return "", fmt.Errorf("marshal public key: %w", err)
	}
	block := &pem.Block{
		Type:  "PUBLIC KEY",
		Bytes: der,
	}
	return string(pem.EncodeToMemory(block)), nil
}

func PublicKeyB64ToPEM(pubB64 string) (string, string, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(pubB64))
	if err != nil || len(raw) != ed25519.PublicKeySize {
		return "", "", errors.New("invalid ed25519 public key")
	}
	pub := ed25519.PublicKey(raw)
	pemStr, err := PublicKeyToPEM(pub)
	if err != nil {
		return "", "", err
	}
	return pemStr, SHA256Hex(pub), nil
}

func SignPayload(privateKeyB64 string, payload []byte) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(privateKeyB64))
	if err != nil || len(raw) != ed25519.PrivateKeySize {
		return "", errors.New("invalid ed25519 private key")
	}
	sig := ed25519.Sign(ed25519.PrivateKey(raw), payload)
	return base64.StdEncoding.EncodeToString(sig), nil
}

func VerifyPayload(publicKeyB64 string, payload []byte, signatureB64 string) bool {
	pubRaw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(publicKeyB64))
	if err != nil || len(pubRaw) != ed25519.PublicKeySize {
		return false
	}
	sigRaw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(signatureB64))
	if err != nil || len(sigRaw) != ed25519.SignatureSize {
		return false
	}
	return ed25519.Verify(ed25519.PublicKey(pubRaw), payload, sigRaw)
}

func ComputeAuditHash(prevHash, envelopeID, actorType, actorID, action, prevState, nextState, detailJSON, createdAt string) string {
	input := strings.Join([]string{
		prevHash,
		envelopeID,
		actorType,
		actorID,
		action,
		prevState,
		nextState,
		detailJSON,
		createdAt,
	}, "|")
	return SHA256String(input)
}
