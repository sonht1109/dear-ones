package secrets

import "testing"

func TestSealAndOpen(t *testing.T) {
	sealed, err := Seal("pepper", "smtp", "hunter2")
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name, pepper, field, stored, want string
		wantErr                           bool
	}{
		{"sealed value", "pepper", "smtp", sealed, "hunter2", false},
		{"value from an older version", "pepper", "smtp", "plain", "plain", false},
		{"wrong pepper", "other", "smtp", sealed, "", true},
		{"value of another field", "pepper", "s3", sealed, "", true},
		{"damaged value", "pepper", "smtp", sealed[:len(sealed)-4], "", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Open(tt.pepper, tt.field, tt.stored)
			if got != tt.want || (err != nil) != tt.wantErr {
				t.Fatalf("got %q, err %v", got, err)
			}
		})
	}
}
