variable "tenancy_ocid" {
  description = "OCID of your tenancy (from OCI console → Profile → Tenancy)"
  type        = string
}

variable "compartment_ocid" {
  description = "OCID of the compartment to deploy into (root compartment OCID = tenancy OCID for simple setups)"
  type        = string
}

variable "region" {
  description = "OCI region, e.g. sa-saopaulo-1"
  type        = string
}

variable "user_ocid" {
  description = "OCID of your OCI user (Profile → User Settings)"
  type        = string
}

variable "fingerprint" {
  description = "Fingerprint of your API signing key"
  type        = string
}

variable "private_key_path" {
  description = "Path to your OCI API private key file"
  type        = string
  default     = "~/.oci/oci_api_key.pem"
}

variable "ssh_public_key" {
  description = "SSH public key to install on the instance (contents of ~/.ssh/id_rsa.pub or similar)"
  type        = string
}

variable "instance_ocpus" {
  description = "OCPUs for the A1.Flex instance (Always Free: up to 4 total)"
  type        = number
  default     = 1
}

variable "instance_memory_gbs" {
  description = "Memory in GB for the A1.Flex instance (Always Free: up to 24 GB total)"
  type        = number
  default     = 6
}

variable "boot_volume_size_gbs" {
  description = "Boot volume size in GB (Always Free: up to 200 GB total block storage)"
  type        = number
  default     = 50
}
