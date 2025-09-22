(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PRODUCT-ID u101)
(define-constant ERR-INVALID-MATERIAL-HASH u102)
(define-constant ERR-INVALID-STAGE u103)
(define-constant ERR-PRODUCT-NOT-FOUND u104)
(define-constant ERR-INVALID-TIMESTAMP u105)
(define-constant ERR-INVALID-ACTOR u106)
(define-constant ERR-MAX-TRANSFORMATIONS u107)
(define-constant ERR-INVALID-STATUS u108)
(define-constant ERR-DUPLICATE-PRODUCT u109)
(define-constant ERR-INVALID-METADATA u110)

(define-data-var product-counter uint u0)
(define-data-var max-products uint u10000)
(define-data-var authority-contract (optional principal) none)

(define-map products
  { product-id: uint }
  {
    material-hash: (buff 32),
    origin: (string-utf8 100),
    certifications: (list 10 (string-utf8 50)),
    transformations: (list 20 { stage: (string-utf8 50), timestamp: uint, actor: principal }),
    status: (string-utf8 20),
    metadata: (string-utf8 200)
  }
)

(define-map products-by-hash
  { material-hash: (buff 32) }
  { product-id: uint }
)

(define-read-only (get-product (product-id uint))
  (map-get? products { product-id: product-id })
)

(define-read-only (get-product-by-hash (material-hash (buff 32)))
  (match (map-get? products-by-hash { material-hash: material-hash })
    entry (ok (map-get? products { product-id: (get product-id entry) }))
    (err ERR-PRODUCT-NOT-FOUND)
  )
)

(define-read-only (get-product-count)
  (ok (var-get product-counter))
)

(define-private (validate-material-hash (hash (buff 32)))
  (if (is-eq (len hash) u32)
      (ok true)
      (err ERR-INVALID-MATERIAL-HASH))
)

(define-private (validate-stage (stage (string-utf8 50)))
  (if (and (> (len stage) u0) (<= (len stage) u50))
      (ok true)
      (err ERR-INVALID-STAGE))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-actor (actor principal))
  (if (not (is-eq actor 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-ACTOR))
)

(define-private (validate-status (status (string-utf8 20)))
  (if (or (is-eq status u"active") (is-eq status u"completed") (is-eq status u"cancelled"))
      (ok true)
      (err ERR-INVALID-STATUS))
)

(define-private (validate-metadata (metadata (string-utf8 200)))
  (if (and (>= (len metadata) u0) (<= (len metadata) u200))
      (ok true)
      (err ERR-INVALID-METADATA))
)

(define-private (validate-certifications (certifications (list 10 (string-utf8 50))))
  (if (<= (len certifications) u10)
      (ok true)
      (err ERR-INVALID-METADATA))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (not (is-eq contract-principal 'SP000000000000000000002Q6VF78)) (err ERR-INVALID-ACTOR))
    (asserts! (is-none (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (register-product
  (material-hash (buff 32))
  (origin (string-utf8 100))
  (certifications (list 10 (string-utf8 50)))
  (initial-stage (string-utf8 50))
  (metadata (string-utf8 200))
)
  (let
    (
      (product-id (var-get product-counter))
      (current-max (var-get max-products))
    )
    (asserts! (< product-id current-max) (err ERR-MAX-TRANSFORMATIONS))
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-material-hash material-hash))
    (try! (validate-stage initial-stage))
    (try! (validate-metadata metadata))
    (try! (validate-certifications certifications))
    (asserts! (is-none (map-get? products-by-hash { material-hash: material-hash })) (err ERR-DUPLICATE-PRODUCT))
    (map-set products
      { product-id: product-id }
      {
        material-hash: (unwrap-panic (to-consensus-buff? material-hash)),
        origin: origin,
        certifications: certifications,
        transformations: (list { stage: initial-stage, timestamp: block-height, actor: tx-sender }),
        status: u"active",
        metadata: metadata
      }
    )
    (map-set products-by-hash { material-hash: (unwrap-panic (to-consensus-buff? material-hash)) } { product-id: product-id })
    (var-set product-counter (+ product-id u1))
    (print { event: "product-registered", id: product-id })
    (ok product-id)
  )
)

(define-public (add-transformation
  (product-id uint)
  (stage (string-utf8 50))
  (metadata (string-utf8 200))
)
  (let
    (
      (product (unwrap! (map-get? products { product-id: product-id }) (err ERR-PRODUCT-NOT-FOUND)))
      (current-transformations (get transformations product))
    )
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-stage stage))
    (try! (validate-metadata metadata))
    (asserts! (< (len current-transformations) u20) (err ERR-MAX-TRANSFORMATIONS))
    (map-set products
      { product-id: product-id }
      (merge product
        {
          transformations: (append current-transformations { stage: stage, timestamp: block-height, actor: tx-sender }),
          metadata: metadata
        }
      )
    )
    (print { event: "transformation-added", id: product-id, stage: stage })
    (ok true)
  )
)

(define-public (update-status
  (product-id uint)
  (new-status (string-utf8 20))
)
  (let
    (
      (product (unwrap! (map-get? products { product-id: product-id }) (err ERR-PRODUCT-NOT-FOUND)))
    )
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-status new-status))
    (map-set products
      { product-id: product-id }
      (merge product { status: new-status })
    )
    (print { event: "status-updated", id: product-id, status: new-status })
    (ok true)
  )
)