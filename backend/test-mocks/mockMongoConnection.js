import mongoose from "mongoose";

mongoose.connect = async () => mongoose;
mongoose.Model.find = () => ({
  sort: async () => [],
  lean: async () => [],
});
mongoose.Model.findById = async () => null;
