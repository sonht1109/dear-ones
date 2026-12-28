package repository

import (
	"context"
	"errors"

	"github.com/jmoiron/sqlx"
)

// Unlimited is a limit that is never reached.
const Unlimited = -1

var ErrLimitReached = errors.New("limit reached")

// insertWithinLimit runs insert only if the total of the user stays within the limit.
// It locks the user, so that two requests at the same time cannot pass the limit together.
func insertWithinLimit(ctx context.Context, db *sqlx.DB, userID, totalQuery string, added, limit int64, insert func(sqlx.ExtContext) error) error {
	if limit < 0 {
		return insert(db)
	}
	tx, err := db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck
	if _, err := tx.ExecContext(ctx, `SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE`, userID); err != nil {
		return err
	}
	var total int64
	if err := tx.GetContext(ctx, &total, totalQuery, userID); err != nil {
		return err
	}
	if total+added > limit {
		return ErrLimitReached
	}
	if err := insert(tx); err != nil {
		return err
	}
	return tx.Commit()
}
