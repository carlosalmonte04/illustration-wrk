const path = require("path");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const {SubresourceIntegrityPlugin} = require("webpack-subresource-integrity");

const htmlMinify = {
  collapseBooleanAttributes: true,
  collapseWhitespace: false,
  conservativeCollapse: false,
  decodeEntities: true,
  html5: true,
  keepClosingSlash: true,
  minifyCSS: { level: 2 },
  minifyJS: true,
  minifyURLs: false,
  removeAttributeQuotes: true,
  removeComments: true,
  removeEmptyAttributes: false,
  removeRedundantAttributes: true,
  removeScriptTypeAttributes: true,
  removeStyleLinkTypeAttributes: true,
  sortAttributes: true,
  sortClassName: true,
  useShortDoctype: true,
};

module.exports = {
  mode: "production",
  entry: {},
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "static/[name].[contenthash].js",
    publicPath: "/",
    clean: true,
    crossOriginLoading: 'anonymous'
  },
    devServer: {
    port: 3000,
    hot: true
  },
  optimization: {
    realContentHash: false,
    minimize: true,
    minimizer: [
      new CssMinimizerPlugin({
        minimizerOptions: {
          preset: [
            "default",
            {
              discardComments: { removeAll: true },
            },
          ],
        },
      }),
    ],
  },
  module: {
    rules: [
      {
        test: /\.(?:js|png|jpe?g|webp|ico|css|webmanifest)$/i,
        type: "asset/resource",
        generator: {
          filename: "static/[name].[contenthash][ext]",
        },
      },
      {
        test: /\.html$/i,
        loader: "html-loader",
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: "./index.html",
      minify: htmlMinify,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(
        __dirname,
        "lost-in-translation/index.html",
      ),
      filename: "lost-in-translation/index.html",
      minify: htmlMinify,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(
        __dirname,
        "lost-in-translation/privacy-policy/index.html",
      ),
      filename: "lost-in-translation/privacy-policy/index.html",
      minify: htmlMinify,
    }),
    new SubresourceIntegrityPlugin({
      hashFuncNames: ['sha384'],
      enabled: 'auto',
    }),
  ],
};
