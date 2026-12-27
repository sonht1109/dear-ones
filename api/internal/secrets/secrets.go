// Package secrets encrypts the few values that the server itself must read again,
// so that a copy of the database is not enough to use them.
package secrets

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strings"
)

const prefix = "sealed:v1:"

// Seal encrypts a value. The name is part of the check, so a value works only in its own place.
func Seal(pepper, name, value string) (string, error) {
	aead, err := newAEAD(pepper)
	if err != nil {
		return "", err
	}
	return prefix + base64.RawStdEncoding.EncodeToString(aead.Seal(nil, nil, []byte(value), []byte(name))), nil
}

// Open decrypts a value from Seal. It returns a value from an older version as it is.
func Open(pepper, name, stored string) (string, error) {
	if !IsSealed(stored) {
		return stored, nil
	}
	data, err := base64.RawStdEncoding.DecodeString(strings.TrimPrefix(stored, prefix))
	if err != nil {
		return "", errors.New("the stored value is damaged")
	}
	aead, err := newAEAD(pepper)
	if err != nil {
		return "", err
	}
	plain, err := aead.Open(nil, nil, data, []byte(name))
	if err != nil {
		return "", errors.New("cannot decrypt the stored value. Was DO_ENCRYPTION_PEPPER changed?")
	}
	return string(plain), nil
}

func IsSealed(stored string) bool {
	return strings.HasPrefix(stored, prefix)
}

func newAEAD(pepper string) (cipher.AEAD, error) {
	mac := hmac.New(sha256.New, []byte(pepper))
	mac.Write([]byte("dear-ones stored secrets v1"))
	block, err := aes.NewCipher(mac.Sum(nil))
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}
